/**
 * Framework-agnostic backend for Invoice Studio.
 *
 * Everything here takes plain objects in and returns plain objects out, so it can be
 * unit-tested against a real Postgres (PGlite) without starting a server. The files
 * in /api are thin Vercel adapters around these functions.
 */
import bcrypt from "bcryptjs";
import { jwtVerify, SignJWT } from "jose";

export interface Db {
  query<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<T[]>;
}

export interface Ctx {
  db: Db;
  secret: string;
  secure: boolean;
}

export interface Req {
  method: string;
  body?: unknown;
  cookieHeader?: string;
  contentType?: string;
}

export interface Res {
  status: number;
  body: unknown;
  cookie?: string;
}

export const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS users (
     id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
     email text UNIQUE NOT NULL,
     password_hash text NOT NULL,
     created_at timestamptz NOT NULL DEFAULT now()
   )`,
  `CREATE TABLE IF NOT EXISTS documents (
     user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     id text NOT NULL,
     data jsonb NOT NULL,
     updated_at bigint NOT NULL,
     deleted boolean NOT NULL DEFAULT false,
     PRIMARY KEY (user_id, id)
   )`,
];

export const LIMITS = {
  passwordMin: 10,
  passwordMax: 200,
  maxDocs: 200,
  maxDocBytes: 600_000,
  maxBatch: 50,
  sessionDays: 30,
  /** Deletion markers are kept this long so other devices can learn about them. */
  tombstoneDays: 90,
};

const COOKIE = "session";
const BCRYPT_COST = 10;
// A real hash of a throwaway value, used so unknown emails take as long to reject as wrong passwords.
const DUMMY_HASH = bcrypt.hashSync("not-a-real-password", BCRYPT_COST);

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

const fail = (status: number, message: string): never => {
  throw new HttpError(status, message);
};

export async function ensureSchema(db: Db) {
  for (const stmt of SCHEMA) await db.query(stmt);
}

/* ---------- validation ---------- */

export function normaliseEmail(raw: unknown): string {
  if (typeof raw !== "string") return fail(400, "Enter a valid email address.");
  const email = raw.trim().toLowerCase();
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return fail(400, "Enter a valid email address.");
  return email;
}

export function checkPassword(raw: unknown): string {
  if (typeof raw !== "string") return fail(400, "Enter a password.");
  if (raw.length < LIMITS.passwordMin) return fail(400, `Use at least ${LIMITS.passwordMin} characters for your password.`);
  if (raw.length > LIMITS.passwordMax) return fail(400, "That password is too long.");
  return raw;
}

const asObject = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

/* ---------- sessions ---------- */

const key = (secret: string) => new TextEncoder().encode(secret);

export async function signToken(user: { id: string; email: string }, secret: string): Promise<string> {
  return new SignJWT({ email: user.email })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(user.id)
    .setIssuedAt()
    .setExpirationTime(`${LIMITS.sessionDays}d`)
    .sign(key(secret));
}

export async function verifyToken(token: string, secret: string): Promise<{ id: string; email: string } | null> {
  try {
    const { payload } = await jwtVerify(token, key(secret), { algorithms: ["HS256"] });
    if (typeof payload.sub !== "string" || typeof payload.email !== "string") return null;
    return { id: payload.sub, email: payload.email };
  } catch {
    return null;
  }
}

export function readCookie(header: string | undefined, name = COOKIE): string | null {
  if (!header) return null;
  for (const part of header.split(";")) {
    const i = part.indexOf("=");
    if (i === -1) continue;
    if (part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return null;
}

export const sessionCookie = (token: string, secure: boolean) =>
  `${COOKIE}=${token}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${LIMITS.sessionDays * 86400}${secure ? "; Secure" : ""}`;

export const clearedCookie = (secure: boolean) => `${COOKIE}=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0${secure ? "; Secure" : ""}`;

async function currentUser(ctx: Ctx, req: Req) {
  const token = readCookie(req.cookieHeader);
  return token ? verifyToken(token, ctx.secret) : null;
}

/* ---------- accounts ---------- */

interface UserRow {
  id: string;
  email: string;
  password_hash: string;
}

export async function register(db: Db, emailRaw: unknown, passwordRaw: unknown) {
  const email = normaliseEmail(emailRaw);
  const password = checkPassword(passwordRaw);
  const hash = await bcrypt.hash(password, BCRYPT_COST);
  try {
    const rows = await db.query<{ id: string }>("INSERT INTO users (email, password_hash) VALUES ($1, $2) RETURNING id", [email, hash]);
    return { id: rows[0].id, email };
  } catch (e) {
    if ((e as { code?: string }).code === "23505") return fail(409, "An account with that email already exists. Try signing in.");
    throw e;
  }
}

export async function login(db: Db, emailRaw: unknown, passwordRaw: unknown) {
  const email = normaliseEmail(emailRaw);
  const password = typeof passwordRaw === "string" ? passwordRaw.slice(0, LIMITS.passwordMax) : "";
  const rows = await db.query<UserRow>("SELECT id, email, password_hash FROM users WHERE email = $1", [email]);
  const user = rows[0];
  const ok = await bcrypt.compare(password, user?.password_hash ?? DUMMY_HASH);
  if (!user || !ok) return fail(401, "Email or password is incorrect.");
  return { id: user.id, email: user.email };
}

function requireJson(req: Req) {
  if (req.method !== "GET" && !(req.contentType ?? "").toLowerCase().includes("application/json")) {
    fail(415, "Send JSON.");
  }
}

export async function handleAuth(ctx: Ctx, action: string, req: Req): Promise<Res> {
  try {
    if (action === "me") {
      if (req.method !== "GET") return fail(405, "Use GET.");
      return { status: 200, body: { user: await currentUser(ctx, req) } };
    }
    if (action === "logout") {
      if (req.method !== "POST") return fail(405, "Use POST.");
      return { status: 200, body: { ok: true }, cookie: clearedCookie(ctx.secure) };
    }
    if (action === "register" || action === "login") {
      if (req.method !== "POST") return fail(405, "Use POST.");
      requireJson(req);
      const body = asObject(req.body);
      const user = action === "register" ? await register(ctx.db, body.email, body.password) : await login(ctx.db, body.email, body.password);
      const token = await signToken(user, ctx.secret);
      return { status: action === "register" ? 201 : 200, body: { user }, cookie: sessionCookie(token, ctx.secure) };
    }
    return fail(404, "Not found.");
  } catch (e) {
    return errorResponse(e);
  }
}

/* ---------- documents ---------- */

export interface StoredDoc {
  id: string;
  data: Record<string, unknown>;
  updatedAt: number;
}

interface DocRow {
  id: string;
  data: Record<string, unknown>;
  updated_at: string | number;
  deleted: boolean;
}

function parseDocs(body: unknown): StoredDoc[] {
  const list = asObject(body).documents;
  if (!Array.isArray(list)) return fail(400, "Send { documents: [...] }.");
  if (list.length > LIMITS.maxBatch) return fail(413, `Send at most ${LIMITS.maxBatch} documents at a time.`);
  return list.map((raw) => {
    const d = asObject(raw);
    const id = d.id;
    const updatedAt = d.updatedAt;
    if (typeof id !== "string" || id.length === 0 || id.length > 64) return fail(400, "Each document needs an id.");
    if (typeof updatedAt !== "number" || !Number.isFinite(updatedAt)) return fail(400, "Each document needs an updatedAt time.");
    const data = asObject(d.data);
    if (Object.keys(data).length === 0) return fail(400, "A document cannot be empty.");
    if (JSON.stringify(data).length > LIMITS.maxDocBytes) return fail(413, "That document is too large. Try a smaller logo.");
    return { id, data, updatedAt: Math.round(updatedAt) };
  });
}

export async function handleDocs(ctx: Ctx, req: Req, id?: string): Promise<Res> {
  try {
    const user = await currentUser(ctx, req);
    if (!user) return fail(401, "Sign in to sync your documents.");

    if (req.method === "GET" && !id) {
      await ctx.db.query("DELETE FROM documents WHERE user_id = $1 AND deleted AND updated_at < $2", [
        user.id,
        Date.now() - LIMITS.tombstoneDays * 86_400_000,
      ]);
      const rows = await ctx.db.query<DocRow>(
        "SELECT id, data, updated_at, deleted FROM documents WHERE user_id = $1 ORDER BY updated_at DESC LIMIT $2",
        [user.id, LIMITS.maxDocs * 2],
      );
      return {
        status: 200,
        body: { documents: rows.map((r) => ({ id: r.id, data: r.data, updatedAt: Number(r.updated_at), deleted: r.deleted })) },
      };
    }

    if (req.method === "POST" && !id) {
      requireJson(req);
      const docs = parseDocs(req.body);
      const [{ count }] = await ctx.db.query<{ count: string | number }>("SELECT count(*) AS count FROM documents WHERE user_id = $1 AND NOT deleted", [user.id]);
      const existing = await ctx.db.query<{ id: string }>("SELECT id FROM documents WHERE user_id = $1 AND NOT deleted AND id = ANY($2)", [user.id, docs.map((d) => d.id)]);
      const brandNew = docs.filter((d) => !existing.some((e) => e.id === d.id)).length;
      if (Number(count) + brandNew > LIMITS.maxDocs) return fail(409, `You can sync up to ${LIMITS.maxDocs} documents. Delete some to add more.`);

      let saved = 0;
      for (const d of docs) {
        // Last write wins: an older copy never overwrites a newer one.
        const rows = await ctx.db.query(
          `INSERT INTO documents (user_id, id, data, updated_at) VALUES ($1, $2, $3::jsonb, $4)
           ON CONFLICT (user_id, id) DO UPDATE SET data = EXCLUDED.data, updated_at = EXCLUDED.updated_at, deleted = false
           WHERE documents.updated_at < EXCLUDED.updated_at
           RETURNING id`,
          [user.id, d.id, JSON.stringify(d.data), d.updatedAt],
        );
        saved += rows.length;
      }
      return { status: 200, body: { saved, skipped: docs.length - saved } };
    }

    if (req.method === "DELETE" && id) {
      if (id.length > 64) return fail(400, "Bad document id.");
      // Keep a marker instead of removing the row, so your other devices learn it was deleted.
      await ctx.db.query(
        `INSERT INTO documents (user_id, id, data, updated_at, deleted) VALUES ($1, $2, '{}'::jsonb, $3, true)
         ON CONFLICT (user_id, id) DO UPDATE SET data = '{}'::jsonb, updated_at = $3, deleted = true`,
        [user.id, id, Date.now()],
      );
      return { status: 200, body: { ok: true } };
    }

    return fail(405, "Method not allowed.");
  } catch (e) {
    return errorResponse(e);
  }
}

function errorResponse(e: unknown): Res {
  if (e instanceof HttpError) return { status: e.status, body: { error: e.message } };
  console.error(e);
  return { status: 500, body: { error: "Something went wrong on our side. Please try again." } };
}
