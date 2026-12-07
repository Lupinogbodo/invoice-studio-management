import { useEffect, useRef, useState } from "react";
import { ApiError, type User } from "./account";
import type { Status } from "./useSync";

interface Props {
  user: User | null;
  status: Status;
  onSignIn: (mode: "login" | "register", email: string, password: string) => Promise<void>;
  onSignOut: () => Promise<void>;
  onSync: () => Promise<void>;
}

const time = (t?: number) => (t ? new Date(t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "");

export function AccountPanel({ user, status, onSignIn, onSignOut, onSync }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [mode, setMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (user) dialog.current?.close();
  }, [user]);

  const open = () => {
    setError(null);
    dialog.current?.showModal();
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await onSignIn(mode, email, password);
      setPassword("");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not reach the server. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  };

  const label =
    status.phase === "syncing"
      ? "Syncing…"
      : status.phase === "synced"
        ? `Synced ${time(status.at)}`
        : status.phase === "error"
          ? "Sync problem"
          : "";

  return (
    <>
      {user ? (
        <div className="account" role="status">
          <span className="who" title={user.email}>{user.email}</span>
          <button type="button" className="link" onClick={() => void onSync()} title={status.message}>
            {label || "Sync now"}
          </button>
          <button type="button" onClick={() => void onSignOut()}>Sign out</button>
        </div>
      ) : (
        status.phase !== "checking" && <button type="button" onClick={open}>Sign in to sync</button>
      )}
      {status.phase === "error" && user && <p className="sync-error">{status.message}</p>}

      <dialog ref={dialog} className="auth no-print" onClose={() => setError(null)}>
        <form onSubmit={submit}>
          <h2>{mode === "login" ? "Sign in" : "Create an account"}</h2>
          <p className="hint">
            Optional. Your invoices stay on this device either way. An account backs them up and lets you open them on
            your phone or another computer.
          </p>
          <label>
            Email
            <input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          </label>
          <label>
            Password {mode === "register" && <small>at least 10 characters</small>}
            <input
              type="password"
              required
              minLength={mode === "register" ? 10 : 1}
              autoComplete={mode === "login" ? "current-password" : "new-password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>
          {error && <p className="error" role="alert">{error}</p>}
          <div className="dialog-actions">
            <button type="submit" className="primary" disabled={busy}>
              {busy ? "Please wait…" : mode === "login" ? "Sign in" : "Create account"}
            </button>
            <button type="button" onClick={() => dialog.current?.close()}>Cancel</button>
          </div>
          <button
            type="button"
            className="link"
            onClick={() => {
              setMode(mode === "login" ? "register" : "login");
              setError(null);
            }}
          >
            {mode === "login" ? "New here? Create an account" : "Already have an account? Sign in"}
          </button>
        </form>
      </dialog>
    </>
  );
}
