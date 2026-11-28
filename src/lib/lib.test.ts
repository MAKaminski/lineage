import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseArxiv } from "./parse";
import { buildGraph } from "./graph";
import { hhi } from "./branch";
import { sankeyImbalance } from "./sankey";
import { RawBundle, type Branch } from "./schema";
import { toAscii } from "./ascii";

const SEEDS = ["1706.03762", "2005.11401", "2106.09685", "2202.05262", "2605.15156"];
const load = (id: string) => RawBundle.parse(JSON.parse(readFileSync(`fixtures/min/${id}.json`, "utf8")));
const graph = (id: string) => buildGraph(load(id), id, { source: "fixture", s2Calls: 0 });

describe("FE.url.parse", () => {
  const valid: [string, string][] = [
    ["2605.15156", "2605.15156"], ["2605.15156v2", "2605.15156"], ["arxiv.org/abs/2605.15156", "2605.15156"],
    ["https://arxiv.org/abs/2605.15156v1", "2605.15156"], ["https://arxiv.org/pdf/2605.15156", "2605.15156"],
    ["https://arxiv.org/pdf/2605.15156v3.pdf", "2605.15156"], ["lineage-graph.vercel.app/abs/1706.03762", "1706.03762"],
    ["  1706.03762  ", "1706.03762"], ["hep-th/9901001", "hep-th/9901001"], ["math.GT/0309136", "math.GT/0309136"],
    ["https://arxiv.org/abs/cs/0112017v1", "cs/0112017"], ["arXiv:0704.0001", "0704.0001"],
  ];
  const invalid = ["", "26O5.15156", "2605.151", "hello", "https://example.com/paper", "12345.67890", "abs/", "cs/12345"];
  it.each(valid)("accepts %s", (raw, id) => expect(parseArxiv(raw)).toEqual({ ok: true, id }));
  it.each(invalid)("rejects %s", (raw) => expect(parseArxiv(raw).ok).toBe(false));
  it("error names the bad input", () => {
    const r = parseArxiv("26O5.15156");
    expect(r.ok === false && r.error).toContain('"26O5.15156" is not an arXiv id');
  });
});

describe.each(SEEDS)("MW.graph.build on fixture %s", (id) => {
  const g = graph(id);
  it("Sankey conserves at every interior node (Δ = 0)", () => {
    expect(Object.values(sankeyImbalance(g.sankey)).every((v) => v === 0)).toBe(true);
    const listed = g.sankey.filter((e) => e.from === "listed").reduce((s, e) => s + e.value, 0);
    expect(listed).toBe(g.nodes.length);
  });
  it("every node has exactly one branch that exists", () => {
    const ids = new Set(g.branches.map((b) => b.id));
    for (const n of g.nodes) expect(ids.has(n.branch)).toBe(true);
    const members = g.branches.flatMap((b) => b.nodes);
    expect(members.length).toBe(g.nodes.length);
    expect(new Set(members).size).toBe(g.nodes.length);
  });
  it("parents are earlier-or-same year and exist", () => {
    const byId = new Map(g.nodes.map((n) => [n.id, n]));
    for (const n of g.nodes) if (n.parent) {
      const p = byId.get(n.parent)!;
      expect(p).toBeDefined();
      if (n.year !== null && p.year !== null) expect(p.year).toBeLessThanOrEqual(n.year);
    }
  });
  it("≤ 6 named branches; stakes sum to 1", () => {
    expect(g.branches.filter((b) => b.id !== "misc").length).toBeLessThanOrEqual(6);
    expect(g.branches.reduce((s, b) => s + b.stake, 0)).toBeCloseTo(1, 6);
  });
  it("blame excludes HEAD authors and caps authors at 10", () => {
    const head = new Set(g.head.authors.map((a) => a.name));
    expect(g.people.some((p) => head.has(p.name))).toBe(false);
    expect(g.nodes.every((n) => n.authors.length <= 10)).toBe(true);
  });
  it("ASCII graph starts at HEAD", () => expect(toAscii(g).startsWith("*   HEAD")).toBe(true));
});

describe("FINDINGS facts", () => {
  it("RAG reference-count gap Δ = 1 is reported, not hidden", () => {
    const g = graph("2005.11401");
    expect(g.meta.referenceCountGap).toBe(1);
    expect(g.meta.warnings.join(" ")).toContain("Δ 1");
  });
  it("MeMo is all untyped (no S2 labels)", () => {
    const g = graph("2605.15156");
    expect(g.nodes.every((n) => n.primary === "untyped")).toBe(true);
    expect(g.stats.influential).toBe(2);
  });
  it("resolution rates match FINDINGS §5", () => {
    expect(SEEDS.map((id) => graph(id).stats.resolved)).toEqual([39, 67, 61, 42, 78]);
  });
  it("Attention scores: 1 + 2·influential + 1·methodology", () => {
    const g = graph("1706.03762");
    for (const n of g.nodes) expect(n.points).toBe(1 + (n.influential ? 2 : 0) + (n.primary === "methodology" ? 1 : 0));
  });
});

describe("MW.people.rank golden (MeMo top 5, independent hand count)", () => {
  it("matches a plain re-count over the trimmed fixture", () => {
    const raw = load("2605.15156");
    const headNames = new Set((raw.paper.authors ?? []).map((a) => a.name));
    const score = new Map<string, number>();
    for (const r of raw.references) {
      const pts = 1 + (r.isInfluential ? 2 : 0); // all MeMo refs untyped → no methodology bonus
      for (const a of (r.citedPaper?.authors ?? []).slice(0, 10)) {
        if (!a.name || headNames.has(a.name)) continue;
        score.set(a.name, (score.get(a.name) ?? 0) + pts);
      }
    }
    const top = [...score.entries()].sort((a, b) => b[1] - a[1])[0][1];
    const g = graph("2605.15156");
    expect(g.people[0].score).toBe(top);
    for (const p of g.people.slice(0, 5)) expect(score.get(p.name)).toBe(p.score);
  });
});

describe("stake math (design fixture)", () => {
  it("5+5+4+4+1 = 19 pts → 26.3/26.3/21.1/21.1/5.3% → HHI 0.23", () => {
    const b = [5, 5, 4, 4, 1].map((p) => ({ stake: p / 19 }) as Branch);
    expect(b.map((x) => +(x.stake * 100).toFixed(1))).toEqual([26.3, 26.3, 21.1, 21.1, 5.3]);
    expect(+hhi(b).toFixed(2)).toBe(0.23);
  });
});

describe("degraded fixtures", () => {
  const syn = (f: string) => buildGraph(RawBundle.parse(JSON.parse(readFileSync(`fixtures/min/${f}.json`, "utf8"))), "2601.00001", { source: "fixture", s2Calls: 0 });
  it("lanes mode when refEdges missing", () => {
    const g = syn("_lanes");
    expect(g.meta.branchMode).toBe("lanes");
    expect(g.branches.map((b) => b.id)).toEqual(["untyped"]);
  });
  it("partial: unresolved refs counted, not plotted", () => {
    const g = syn("_partial");
    expect(g.stats.resolved).toBeLessThan(g.stats.refs);
    expect(g.nodes.filter((n) => !n.resolved).every((n) => !n.plotted && n.branch === "misc")).toBe(true);
  });
  it("empty paper builds a valid empty graph", () => {
    const g = syn("_empty");
    expect(g.nodes).toHaveLength(0);
    expect(g.stats.hhi).toBe(0);
  });
});
