import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { api, ApiError, type User } from "./account";
import type { Persisted } from "./store";
import { applyRemote, planSync, toRemote } from "./sync";

export type Phase = "checking" | "out" | "syncing" | "synced" | "error";
export interface Status {
  phase: Phase;
  message?: string;
  at?: number;
}

const DEBOUNCE_MS = 2500;

/**
 * Optional cloud sync. The app works fully without an account; this only adds a safety net
 * and multi-device access. Local data is never discarded: documents are merged, last write wins.
 */
export function useSync(state: Persisted, setState: Dispatch<SetStateAction<Persisted>>) {
  const [user, setUser] = useState<User | null>(null);
  const [status, setStatus] = useState<Status>({ phase: "checking" });
  const latest = useRef(state);
  latest.current = state;
  const running = useRef(false);
  const queued = useRef(false);
  const runRef = useRef<() => Promise<void>>(async () => {});

  const run = useCallback(async () => {
    if (running.current) {
      queued.current = true;
      return;
    }
    running.current = true;
    setStatus((s) => ({ ...s, phase: "syncing" }));
    try {
      const deletes = latest.current.pendingDeletes ?? [];
      for (const id of deletes) await api.remove(id);
      if (deletes.length) {
        setState((s) => ({ ...s, pendingDeletes: (s.pendingDeletes ?? []).filter((id) => !deletes.includes(id)) }));
      }

      const remote = await api.pull();
      const s0 = latest.current;
      const local = [s0.current, ...s0.saved.filter((d) => d.id !== s0.current.id)];
      const plan = planSync(local, remote);
      if (plan.push.length) await api.push(plan.push.map(toRemote));
      if (plan.apply.length || plan.remove.length) setState((s) => applyRemote(s, plan.apply, plan.remove));
      setStatus({ phase: "synced", at: Date.now() });
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) {
        setUser(null);
        setStatus({ phase: "out" });
      } else {
        setStatus({ phase: "error", message: (e as Error).message });
      }
    } finally {
      running.current = false;
      if (queued.current) {
        queued.current = false;
        window.setTimeout(() => void runRef.current(), 0);
      }
    }
  }, [setState]);
  runRef.current = run;

  useEffect(() => {
    let alive = true;
    api
      .me()
      .then((u) => {
        if (!alive) return;
        setUser(u);
        setStatus({ phase: u ? "syncing" : "out" });
      })
      .catch(() => alive && setStatus({ phase: "out" }));
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (user) void run();
  }, [user, run]);

  useEffect(() => {
    if (!user) return;
    const t = window.setTimeout(() => void runRef.current(), DEBOUNCE_MS);
    return () => window.clearTimeout(t);
  }, [user, state.current.updatedAt, state.saved, state.pendingDeletes]);

  useEffect(() => {
    if (!user) return;
    const onOnline = () => void runRef.current();
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
  }, [user]);

  const signIn = useCallback(async (mode: "login" | "register", email: string, password: string) => {
    const u = mode === "register" ? await api.register(email, password) : await api.login(email, password);
    setUser(u);
  }, []);

  const signOut = useCallback(async () => {
    try {
      await api.logout();
    } finally {
      setUser(null);
      setStatus({ phase: "out" });
    }
  }, []);

  return { user, status, signIn, signOut, syncNow: run };
}
