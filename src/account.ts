import type { RemoteDoc } from "./sync";

export interface User {
  id: string;
  email: string;
}

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      credentials: "same-origin",
      ...init,
      headers: { ...(init.body ? { "Content-Type": "application/json" } : {}), ...init.headers },
    });
  } catch {
    throw new ApiError("You appear to be offline. Your work is saved on this device and will sync later.", 0);
  }

  const type = res.headers.get("content-type") ?? "";
  if (!type.includes("application/json")) {
    // The static dev server has no /api routes; production always returns JSON.
    throw new ApiError("Accounts are not available in this environment.", res.status);
  }
  const body = (await res.json()) as T & { error?: string };
  if (!res.ok) throw new ApiError(body.error ?? "Something went wrong.", res.status);
  return body;
}

export const api = {
  me: () => call<{ user: User | null }>("/api/auth/me").then((r) => r.user),
  register: (email: string, password: string) =>
    call<{ user: User }>("/api/auth/register", { method: "POST", body: JSON.stringify({ email, password }) }).then((r) => r.user),
  login: (email: string, password: string) =>
    call<{ user: User }>("/api/auth/login", { method: "POST", body: JSON.stringify({ email, password }) }).then((r) => r.user),
  logout: () => call<{ ok: true }>("/api/auth/logout", { method: "POST", body: "{}" }),
  pull: () => call<{ documents: RemoteDoc[] }>("/api/docs").then((r) => r.documents),
  async push(documents: RemoteDoc[]) {
    for (let i = 0; i < documents.length; i += 50) {
      await call("/api/docs", { method: "POST", body: JSON.stringify({ documents: documents.slice(i, i + 50) }) });
    }
  },
  remove: (id: string) => call<{ ok: true }>(`/api/docs/${encodeURIComponent(id)}`, { method: "DELETE" }),
};
