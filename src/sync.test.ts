import { describe, expect, it } from "vitest";
import { blankDoc, type Doc, type Persisted } from "./store";
import { applyRemote, isBlank, planSync, toRemote } from "./sync";

const made = (id: string, updatedAt: number, client = "Acme Ltd"): Doc => {
  const d = blankDoc();
  d.id = id;
  d.updatedAt = updatedAt;
  d.to.name = client;
  d.lines[0].description = "Work";
  d.lines[0].rate = 100;
  return d;
};

describe("isBlank", () => {
  it("is true for an untouched document and false once something is typed", () => {
    expect(isBlank(blankDoc())).toBe(true);
    expect(isBlank(made("a", 1))).toBe(false);
    const d = blankDoc();
    d.notes = "x";
    expect(isBlank(d)).toBe(false);
  });

  it("ignores business details carried over from a previous document", () => {
    const d = blankDoc();
    d.from.name = "My Studio";
    expect(isBlank(d)).toBe(true);
  });
});

describe("planSync", () => {
  it("uploads local-only documents but never blank ones", () => {
    const plan = planSync([made("a", 1), blankDoc()], []);
    expect(plan.push.map((d) => d.id)).toEqual(["a"]);
    expect(plan.apply).toEqual([]);
  });

  it("downloads server-only documents", () => {
    const plan = planSync([], [toRemote(made("r", 5))]);
    expect(plan.apply.map((d) => d.id)).toEqual(["r"]);
    expect(plan.apply[0].updatedAt).toBe(5);
  });

  it("keeps the newer side when both have the document", () => {
    const newerLocal = planSync([made("a", 10)], [toRemote(made("a", 5))]);
    expect(newerLocal.push).toHaveLength(1);
    expect(newerLocal.apply).toHaveLength(0);
    const newerRemote = planSync([made("a", 5)], [toRemote(made("a", 10, "Changed"))]);
    expect(newerRemote.push).toHaveLength(0);
    expect(newerRemote.apply[0].to.name).toBe("Changed");
  });

  it("does nothing when both sides match", () => {
    const plan = planSync([made("a", 5)], [toRemote(made("a", 5))]);
    expect(plan).toEqual({ push: [], apply: [], remove: [] });
  });

  it("does not resurrect documents deleted on this device", () => {
    const plan = planSync([], [toRemote(made("gone", 5))], new Set(["gone"]));
    expect(plan.apply).toEqual([]);
  });
});

describe("deletions", () => {
  const tomb = (id: string, updatedAt: number) => ({ id, updatedAt, data: {}, deleted: true });

  it("removes a local copy that was deleted elsewhere after it was last edited", () => {
    const plan = planSync([made("a", 5)], [tomb("a", 9)]);
    expect(plan.remove).toEqual(["a"]);
    expect(plan.push).toEqual([]);
  });

  it("keeps and re-uploads a local edit made after the deletion", () => {
    const plan = planSync([made("a", 20)], [tomb("a", 9)]);
    expect(plan.remove).toEqual([]);
    expect(plan.push.map((d) => d.id)).toEqual(["a"]);
  });

  it("never downloads a deleted document", () => {
    expect(planSync([], [tomb("a", 9)]).apply).toEqual([]);
  });
});

describe("applyRemote", () => {
  it("drops removed documents and replaces an open one that was deleted elsewhere", () => {
    const s: Persisted = { current: made("cur", 1), saved: [made("x", 1), made("y", 1)] };
    const next = applyRemote(s, [], ["x", "cur"]);
    expect(next.saved.map((d) => d.id)).toEqual(["y"]);
    expect(next.current.id).not.toBe("cur");
    expect(isBlank(next.current)).toBe(true);
  });

  const state = (): Persisted => ({ current: made("cur", 1), saved: [made("old", 1)] });

  it("returns the same state when there is nothing to apply", () => {
    const s = state();
    expect(applyRemote(s, [])).toBe(s);
  });

  it("replaces the open document when the server has a newer copy", () => {
    const next = applyRemote(state(), [made("cur", 9, "From phone")]);
    expect(next.current.to.name).toBe("From phone");
    expect(next.saved).toHaveLength(1);
  });

  it("adds and updates saved documents, newest first", () => {
    const next = applyRemote(state(), [made("old", 7, "Updated"), made("new", 20)]);
    expect(next.saved.map((d) => d.id)).toEqual(["new", "old"]);
    expect(next.saved[1].to.name).toBe("Updated");
  });
});
