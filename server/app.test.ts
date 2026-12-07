import { PGlite } from "@electric-sql/pglite";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  ensureSchema,
  handleAuth,
  handleDocs,
  LIMITS,
  readCookie,
  signToken,
  verifyToken,
  type Ctx,
  type Req,
} from "./app.js";

const SECRET = "test-secret-test-secret-test-secret-123";
let pg: PGlite;
let ctx: Ctx;

beforeAll(async () => {
  pg = new PGlite();
  ctx = { db: { query: async (t, p) => (await pg.query(t, p as never[])).rows as never }, secret: SECRET, secure: false };
  await ensureSchema(ctx.db);
});

beforeEach(async () => {
  await pg.query("DELETE FROM users");
});

const json = (method: string, body?: unknown, cookieHeader?: string): Req => ({ method, body, cookieHeader, contentType: "application/json" });
const cookieFrom = (setCookie?: string) => (setCookie ?? "").split(";")[0];

async function signUp(email = "ada@example.com", password = "correct horse battery") {
  const res = await handleAuth(ctx, "register", json("POST", { email, password }));
  return { res, cookie: cookieFrom(res.cookie) };
}

describe("accounts", () => {
  it("registers, sets an HttpOnly session cookie and never returns the hash", async () => {
    const { res } = await signUp();
    expect(res.status).toBe(201);
    expect(res.cookie).toMatch(/HttpOnly/);
    expect(res.cookie).toMatch(/SameSite=Lax/);
    expect(JSON.stringify(res.body)).not.toMatch(/hash|\$2/);
    const stored = await pg.query<{ password_hash: string }>("SELECT password_hash FROM users");
    expect(stored.rows[0].password_hash).toMatch(/^\$2[aby]\$/);
  });

  it("normalises email so sign-in is not case sensitive", async () => {
    await signUp("Ada@Example.com");
    const res = await handleAuth(ctx, "login", json("POST", { email: " ada@example.COM ", password: "correct horse battery" }));
    expect(res.status).toBe(200);
  });

  it("rejects duplicate emails, bad emails and weak passwords", async () => {
    await signUp();
    expect((await signUp()).res.status).toBe(409);
    expect((await signUp("not-an-email")).res.status).toBe(400);
    expect((await signUp("b@example.com", "short")).res.status).toBe(400);
    expect((await signUp("c@example.com", "x".repeat(LIMITS.passwordMax + 1))).res.status).toBe(400);
  });

  it("gives the same error for a wrong password and an unknown email", async () => {
    await signUp();
    const wrong = await handleAuth(ctx, "login", json("POST", { email: "ada@example.com", password: "wrong password!!" }));
    const unknown = await handleAuth(ctx, "login", json("POST", { email: "nobody@example.com", password: "wrong password!!" }));
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(wrong.body).toEqual(unknown.body);
  });

  it("reports the signed-in user, or null when signed out", async () => {
    const { cookie } = await signUp();
    const me = await handleAuth(ctx, "me", { method: "GET", cookieHeader: cookie });
    expect(me.body).toMatchObject({ user: { email: "ada@example.com" } });
    expect((await handleAuth(ctx, "me", { method: "GET" })).body).toEqual({ user: null });
    expect((await handleAuth(ctx, "me", { method: "GET", cookieHeader: "session=garbage" })).body).toEqual({ user: null });
  });

  it("clears the cookie on logout", async () => {
    const res = await handleAuth(ctx, "logout", json("POST"));
    expect(res.cookie).toMatch(/Max-Age=0/);
  });

  it("insists on JSON for state-changing requests", async () => {
    const res = await handleAuth(ctx, "login", { method: "POST", body: "email=a&password=b", contentType: "application/x-www-form-urlencoded" });
    expect(res.status).toBe(415);
  });

  it("marks the cookie Secure in production", async () => {
    const res = await handleAuth({ ...ctx, secure: true }, "register", json("POST", { email: "s@example.com", password: "correct horse battery" }));
    expect(res.cookie).toMatch(/; Secure/);
  });

  it("returns 405 and 404 for the wrong method or unknown action", async () => {
    expect((await handleAuth(ctx, "login", { method: "GET" })).status).toBe(405);
    expect((await handleAuth(ctx, "nope", json("POST"))).status).toBe(404);
  });
});

describe("tokens", () => {
  it("round-trips and rejects tampering, wrong secrets and expiry-less junk", async () => {
    const token = await signToken({ id: "u1", email: "a@b.co" }, SECRET);
    expect(await verifyToken(token, SECRET)).toEqual({ id: "u1", email: "a@b.co" });
    expect(await verifyToken(token, "another-secret-another-secret-12345")).toBeNull();
    expect(await verifyToken(`${token}x`, SECRET)).toBeNull();
    expect(await verifyToken("a.b.c", SECRET)).toBeNull();
  });

  it("parses cookies", () => {
    expect(readCookie("a=1; session=abc; b=2")).toBe("abc");
    expect(readCookie("a=1")).toBeNull();
    expect(readCookie(undefined)).toBeNull();
  });
});

describe("documents", () => {
  const doc = (id: string, updatedAt: number, extra: Record<string, unknown> = {}) => ({ id, updatedAt, data: { number: id, ...extra } });

  it("requires sign-in", async () => {
    expect((await handleDocs(ctx, { method: "GET" })).status).toBe(401);
    expect((await handleDocs(ctx, json("POST", { documents: [] }))).status).toBe(401);
  });

  it("saves and lists documents, newest first", async () => {
    const { cookie } = await signUp();
    const save = await handleDocs(ctx, json("POST", { documents: [doc("a", 100), doc("b", 200)] }, cookie));
    expect(save.body).toEqual({ saved: 2, skipped: 0 });
    const list = (await handleDocs(ctx, { method: "GET", cookieHeader: cookie })).body as { documents: { id: string; updatedAt: number }[] };
    expect(list.documents.map((d) => d.id)).toEqual(["b", "a"]);
    expect(list.documents[0].updatedAt).toBe(200);
  });

  it("is last-write-wins: older copies never overwrite newer ones", async () => {
    const { cookie } = await signUp();
    await handleDocs(ctx, json("POST", { documents: [doc("a", 200, { v: "new" })] }, cookie));
    const stale = await handleDocs(ctx, json("POST", { documents: [doc("a", 100, { v: "old" })] }, cookie));
    expect(stale.body).toEqual({ saved: 0, skipped: 1 });
    const fresh = await handleDocs(ctx, json("POST", { documents: [doc("a", 300, { v: "newest" })] }, cookie));
    expect(fresh.body).toEqual({ saved: 1, skipped: 0 });
    const list = (await handleDocs(ctx, { method: "GET", cookieHeader: cookie })).body as { documents: { data: { v: string } }[] };
    expect(list.documents[0].data.v).toBe("newest");
  });

  it("keeps each user's documents private", async () => {
    const ada = await signUp("ada@example.com");
    const bob = await signUp("bob@example.com");
    await handleDocs(ctx, json("POST", { documents: [doc("same-id", 1, { owner: "ada" })] }, ada.cookie));
    await handleDocs(ctx, json("POST", { documents: [doc("same-id", 1, { owner: "bob" })] }, bob.cookie));
    const adas = (await handleDocs(ctx, { method: "GET", cookieHeader: ada.cookie })).body as { documents: { data: { owner: string } }[] };
    expect(adas.documents).toHaveLength(1);
    expect(adas.documents[0].data.owner).toBe("ada");
    // Bob deleting "same-id" must not touch Ada's copy.
    await handleDocs(ctx, { method: "DELETE", cookieHeader: bob.cookie }, "same-id");
    const after = (await handleDocs(ctx, { method: "GET", cookieHeader: ada.cookie })).body as { documents: { deleted: boolean }[] };
    expect(after.documents).toHaveLength(1);
    expect(after.documents[0].deleted).toBe(false);
  });

  it("deletes with a marker so other devices can learn about it", async () => {
    const { cookie } = await signUp();
    await handleDocs(ctx, json("POST", { documents: [doc("a", 1)] }, cookie));
    expect((await handleDocs(ctx, { method: "DELETE", cookieHeader: cookie }, "a")).status).toBe(200);
    const list = (await handleDocs(ctx, { method: "GET", cookieHeader: cookie }) ).body as { documents: { id: string; deleted: boolean; data: object }[] };
    expect(list.documents).toHaveLength(1);
    expect(list.documents[0]).toMatchObject({ id: "a", deleted: true, data: {} });
  });

  it("stops stale copies reviving a deletion, but lets a genuinely newer edit win", async () => {
    const { cookie } = await signUp();
    await handleDocs(ctx, json("POST", { documents: [doc("a", 1)] }, cookie));
    await handleDocs(ctx, { method: "DELETE", cookieHeader: cookie }, "a");
    const stale = await handleDocs(ctx, json("POST", { documents: [doc("a", 2)] }, cookie));
    expect(stale.body).toEqual({ saved: 0, skipped: 1 });
    const revived = await handleDocs(ctx, json("POST", { documents: [doc("a", Date.now() + 10_000, { back: true })] }, cookie));
    expect(revived.body).toEqual({ saved: 1, skipped: 0 });
    const list = (await handleDocs(ctx, { method: "GET", cookieHeader: cookie })).body as { documents: { deleted: boolean }[] };
    expect(list.documents[0].deleted).toBe(false);
  });

  it("clears out old deletion markers", async () => {
    const { cookie } = await signUp();
    await handleDocs(ctx, json("POST", { documents: [doc("old", 1)] }, cookie));
    await handleDocs(ctx, { method: "DELETE", cookieHeader: cookie }, "old");
    await pg.query("UPDATE documents SET updated_at = $1", [Date.now() - (LIMITS.tombstoneDays + 1) * 86_400_000]);
    const list = (await handleDocs(ctx, { method: "GET", cookieHeader: cookie })).body as { documents: unknown[] };
    expect(list.documents).toHaveLength(0);
  });

  it("does not count deleted documents towards the cap", async () => {
    const { cookie } = await signUp();
    for (let start = 0; start < LIMITS.maxDocs; start += LIMITS.maxBatch) {
      const batch = Array.from({ length: LIMITS.maxBatch }, (_, i) => doc(`d${start + i}`, 1));
      await handleDocs(ctx, json("POST", { documents: batch }, cookie));
    }
    await handleDocs(ctx, { method: "DELETE", cookieHeader: cookie }, "d0");
    expect((await handleDocs(ctx, json("POST", { documents: [doc("fresh", 1)] }, cookie))).status).toBe(200);
  });

  it("validates input", async () => {
    const { cookie } = await signUp();
    const post = (body: unknown) => handleDocs(ctx, json("POST", body, cookie));
    expect((await post({})).status).toBe(400);
    expect((await post({ documents: [{ id: "", updatedAt: 1, data: { a: 1 } }] })).status).toBe(400);
    expect((await post({ documents: [{ id: "a", updatedAt: "x", data: { a: 1 } }] })).status).toBe(400);
    expect((await post({ documents: [{ id: "a", updatedAt: 1, data: {} }] })).status).toBe(400);
    expect((await post({ documents: [doc("big", 1, { logo: "x".repeat(LIMITS.maxDocBytes + 1) })] })).status).toBe(413);
    expect((await post({ documents: Array.from({ length: LIMITS.maxBatch + 1 }, (_, i) => doc(`d${i}`, 1)) })).status).toBe(413);
  });

  it("enforces the per-user document cap but still allows updates at the cap", async () => {
    const { cookie } = await signUp();
    for (let start = 0; start < LIMITS.maxDocs; start += LIMITS.maxBatch) {
      const batch = Array.from({ length: LIMITS.maxBatch }, (_, i) => doc(`d${start + i}`, 1));
      expect((await handleDocs(ctx, json("POST", { documents: batch }, cookie))).status).toBe(200);
    }
    expect((await handleDocs(ctx, json("POST", { documents: [doc("one-too-many", 1)] }, cookie))).status).toBe(409);
    expect((await handleDocs(ctx, json("POST", { documents: [doc("d0", 2)] }, cookie))).status).toBe(200);
  });

  it("stores jsonb safely, including quotes and unicode", async () => {
    const { cookie } = await signUp();
    const tricky = { client: `O'Brien "&" Sons; DROP TABLE users;--`, note: "Café 日本語 ₦" };
    await handleDocs(ctx, json("POST", { documents: [doc("t", 1, tricky)] }, cookie));
    const list = (await handleDocs(ctx, { method: "GET", cookieHeader: cookie })).body as { documents: { data: typeof tricky }[] };
    expect(list.documents[0].data.client).toBe(tricky.client);
    expect(list.documents[0].data.note).toBe(tricky.note);
    expect((await pg.query("SELECT count(*)::int AS n FROM users")).rows[0]).toEqual({ n: 1 });
  });
});
