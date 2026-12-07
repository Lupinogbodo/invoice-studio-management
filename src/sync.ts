import { blankDoc, type Doc, type Persisted } from "./store";

export interface RemoteDoc {
  id: string;
  data: Record<string, unknown>;
  updatedAt: number;
  /** A deletion marker: the document was deleted on some device at updatedAt. */
  deleted?: boolean;
}

/** A document nobody has typed anything into yet. These are never uploaded. */
export function isBlank(d: Doc): boolean {
  const noLines = d.lines.every((l) => !l.description.trim() && !l.rate);
  return noLines && !d.to.name.trim() && !d.to.email.trim() && !d.notes.trim();
}

export interface Plan {
  /** Local documents to upload (new, or newer than the server copy). */
  push: Doc[];
  /** Server documents to bring onto this device (new here, or newer than the local copy). */
  apply: Doc[];
  /** Ids deleted elsewhere after this device last changed them. */
  remove: string[];
}

/**
 * Decide what moves in each direction. Last write wins per document, by updatedAt.
 * `deleted` holds ids removed on this device while offline, so they are not pulled back.
 */
export function planSync(local: Doc[], remote: RemoteDoc[], deleted: ReadonlySet<string> = new Set()): Plan {
  const remoteById = new Map(remote.map((r) => [r.id, r]));
  const push: Doc[] = [];
  const apply: Doc[] = [];
  const remove: string[] = [];

  for (const l of local) {
    if (deleted.has(l.id)) continue;
    const r = remoteById.get(l.id);
    if (!r) {
      if (!isBlank(l)) push.push(l);
    } else if (r.deleted) {
      // Whoever touched it last wins: a later local edit revives it, otherwise the deletion applies here.
      if (l.updatedAt > r.updatedAt) {
        if (!isBlank(l)) push.push(l);
      } else {
        remove.push(l.id);
      }
    } else if (l.updatedAt > r.updatedAt) {
      push.push(l);
    } else if (r.updatedAt > l.updatedAt) {
      apply.push(fromRemote(r));
    }
  }

  const localIds = new Set(local.map((l) => l.id));
  for (const r of remote) {
    if (!localIds.has(r.id) && !deleted.has(r.id) && !r.deleted) apply.push(fromRemote(r));
  }
  return { push, apply, remove };
}

function fromRemote(r: RemoteDoc): Doc {
  return { ...(r.data as unknown as Doc), id: r.id, updatedAt: r.updatedAt };
}

/** Fold documents pulled from the server into local state without losing anything. */
export function applyRemote(state: Persisted, apply: Doc[], remove: string[] = []): Persisted {
  if (apply.length === 0 && remove.length === 0) return state;
  let current = state.current;
  const saved = new Map(state.saved.map((d) => [d.id, d]));
  for (const id of remove) saved.delete(id);
  // If the document you have open was deleted elsewhere, start a fresh one rather than leaving a ghost.
  if (remove.includes(current.id)) current = blankDoc(current, current.kind);
  for (const d of apply) {
    if (d.id === current.id) current = d;
    else saved.set(d.id, d);
  }
  return { ...state, current, saved: [...saved.values()].sort((a, b) => b.updatedAt - a.updatedAt) };
}

export const toRemote = (d: Doc): RemoteDoc => ({ id: d.id, updatedAt: d.updatedAt, data: d as unknown as Record<string, unknown> });
