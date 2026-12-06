import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildGraph } from "./graph";
import { replayOpenAlex } from "./oa-replay";
import { recoverReferences } from "./recover";
import { RawBundle } from "./schema";

const SEEDS = ["1706.03762", "2005.11401", "2106.09685", "2202.05262", "2605.15156"];
const raw = (id: string) => RawBundle.parse(JSON.parse(readFileSync(`fixtures/min/${id}.json`, "utf8")));
const build = (id: string, r = raw(id)) => buildGraph(r, id, { source: "fixture", s2Calls: 0 });

describe("MW.merge.assign", () => {
  it.each(SEEDS)("%s: parents + merges + forward = in-set edges (Δ 0); parents untouched", async (id) => {
    const r = (await recoverReferences(raw(id), replayOpenAlex())).raw; // seeds are built with MW.ref.recover applied
    const g = build(id, r);
    const parents = g.nodes.filter((n) => n.parent).length;
    const byId = new Map(g.nodes.map((n) => [n.id, n]));
    const forward = (r.refEdges ?? []).flatMap((e) => e.refs.map((t) => [e.id, t] as const))
      .filter(([s, t]) => s !== t && byId.get(s)?.resolved && byId.get(t)?.resolved && byId.get(t)!.id !== byId.get(s)!.parent && byId.get(s)!.year !== null && byId.get(t)!.year !== null && byId.get(t)!.year! > byId.get(s)!.year!).length;
    expect(parents + g.merges.length + forward).toBe(g.stats.crossCitations);
    expect(g.merges.every((m) => byId.get(m.source)!.parent !== m.target)).toBe(true);
    const seed = JSON.parse(readFileSync(`public/seeds/${id}.json`, "utf8")) as { nodes: { id: string; parent: string | null }[] };
    expect(Object.fromEntries(g.nodes.map((n) => [n.id, n.parent]))).toEqual(Object.fromEntries(seed.nodes.map((n) => [n.id, n.parent])));
  });
  it("lanes mode (no refEdges): no merges, no convergence, a warning", () => {
    const g = build("1706.03762", { ...raw("1706.03762"), refEdges: null });
    expect(g.merges).toEqual([]);
    expect(g.convergence).toEqual([]);
    expect(g.meta.warnings.some((w) => w.includes("Merges need the citation links"))).toBe(true);
  });
});

describe("MW.merge.base", () => {
  it("golden 1706.03762: 9 of 10 named pairs converge; neural-machine × deep-residual = Xception (2016), 5 shared", () => {
    const g = build("1706.03762");
    expect(g.convergence.length).toBe(10);
    expect(g.convergence.filter((c) => c.mergeBase).length).toBe(9);
    const c = g.convergence.find((x) => [x.a, x.b].sort().join("|") === "deep-residual|neural-machine")!;
    const base = g.nodes.find((n) => n.id === c.mergeBase)!;
    expect([base.short, base.year, c.shared]).toEqual(["Xception", 2016, 5]);
    expect(g.convergence.find((x) => [x.a, x.b].sort().join("|") === "deep-residual|effective")!.mergeBase).toBeNull();
  });
  it.each([["2005.11401", 14, 15], ["2106.09685", 9, 15], ["2202.05262", 10, 10], ["2605.15156", 10, 15]])("%s: %i of %i pairs converge", (id, k, n) => {
    const g = build(id);
    expect([g.convergence.filter((c) => c.mergeBase).length, g.convergence.length]).toEqual([k, n]);
  });
});

describe("MW.people.rank + merges", () => {
  it("adds branches[] and a merge-base; scores and Σ stakes unchanged", () => {
    const g = build("2605.15156");
    const seed = JSON.parse(readFileSync("public/seeds/2605.15156.json", "utf8")) as { people: { name: string; score: number }[] };
    expect(g.people.map((p) => [p.name, p.score])).toEqual(seed.people.map((p) => [p.name, p.score]));
    expect(g.people.every((p) => p.branches && p.branches.length >= 1 && p.branches.includes(p.branch))).toBe(true);
    const multi = g.people.filter((p) => p.branches!.filter((b) => b !== "misc").length >= 2);
    expect(multi.length).toBeGreaterThan(0);
    expect(multi.every((p) => p.mergeBase !== undefined)).toBe(true);
    expect(g.branches.reduce((s, b) => s + b.stake, 0)).toBeCloseTo(1, 9);
  });
});
