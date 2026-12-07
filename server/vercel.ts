import { neon } from "@neondatabase/serverless";
import type { VercelRequest, VercelResponse } from "@vercel/node";
import { ensureSchema, type Ctx, type Db, type Req, type Res } from "./app.js";

let schemaReady: Promise<void> | null = null;
let cachedDb: Db | null = null;

function getDb(): Db {
  if (cachedDb) return cachedDb;
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  const sql = neon(url);
  cachedDb = { query: async <T,>(text: string, params: unknown[] = []) => (await sql.query(text, params)) as T[] };
  return cachedDb;
}

export async function buildCtx(): Promise<Ctx> {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.length < 32) throw new Error("JWT_SECRET must be set to a random string of at least 32 characters");
  const db = getDb();
  // Create the tables on the first request after a cold start, so setup is just two environment variables.
  schemaReady ??= ensureSchema(db).catch((e) => {
    schemaReady = null;
    throw e;
  });
  await schemaReady;
  const secure = process.env.NODE_ENV === "production" || Boolean(process.env.VERCEL);
  return { db, secret, secure };
}

export const toReq = (req: VercelRequest): Req => ({
  method: req.method ?? "GET",
  body: req.body,
  cookieHeader: req.headers.cookie,
  contentType: req.headers["content-type"],
});

export function send(res: VercelResponse, out: Res) {
  res.setHeader("Cache-Control", "no-store");
  if (out.cookie) res.setHeader("Set-Cookie", out.cookie);
  res.status(out.status).json(out.body);
}

/** Wraps a handler so configuration problems come back as a clear 500 rather than a crash. */
export function safe(fn: (req: VercelRequest, res: VercelResponse) => Promise<void>) {
  return async (req: VercelRequest, res: VercelResponse) => {
    try {
      await fn(req, res);
    } catch (e) {
      console.error(e);
      res.status(500).json({ error: "The server is not configured correctly." });
    }
  };
}
