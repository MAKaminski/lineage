import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { classifyRef } from "./classify";
import { buildGraph } from "./graph";
import { sankeyImbalance } from "./sankey";
import { RawBundle } from "./schema";

const SEEDS = ["1706.03762", "2005.11401", "2106.09685", "2202.05262", "2605.15156"];
const raw = (id: string) => RawBundle.parse(JSON.parse(readFileSync(`fixtures/min/${id}.json`, "utf8")));

/** Golden labels for every detached row in the 5 seed fixtures (issue #10): seed#index. */
const REAL = new Set(["1706.03762#37", "1706.03762#40", "2106.09685#9", "2202.05262#37", "2202.05262#39", "2605.15156#80"]);

describe("MW.ref.classify golden set (26 detached rows)", () => {
  const rows = SEEDS.flatMap((id) => raw(id).references.map((r, i) => ({ key: `${id}#${i}`, r })).filter(({ r }) => !r.citedPaper?.paperId));
  it("has the 26 labelled rows", () => expect(rows.length).toBe(26));
  it("catches 20/20 junk and drops 0/6 real works", () => {
    const got = rows.map(({ key, r }) => ({ key, kind: classifyRef(r.citedPaper?.title, { resolved: false, authorCount: (r.citedPaper?.authors ?? []).length }) }));
    expect(got.filter((g) => REAL.has(g.key) && g.kind === "notCitation").map((g) => g.key)).toEqual([]);
    expect(got.filter((g) => !REAL.has(g.key) && g.kind === "citation").map((g) => g.key)).toEqual([]);
  });
  it("never touches resolved papers or rows with authors", () => {
    expect(classifyRef("c) Did you", { resolved: true, authorCount: 0 })).toBe("citation");
    expect(classifyRef("DeepMind", { resolved: false, authorCount: 1 })).toBe("citation");
  });
});

describe("MW.ref.classify in the graph", () => {
  it("2202.05262: misc/ stake 20.0%, Sankey conserves, 15 skipped", () => {
    const g = buildGraph(raw("2202.05262"), "2202.05262", { source: "fixture", s2Calls: 0 });
    expect(g.meta.skipped).toEqual({ notCitation: 15, pointsRemoved: 15 });
    expect(g.branches.find((b) => b.id === "misc")!.stake).toBeCloseTo(0.2, 3);
    expect(Object.values(sankeyImbalance(g.sankey)).every((v) => v === 0)).toBe(true);
    expect(g.sankey.find((e) => e.to === "not a citation")!.value).toBe(15);
    expect(g.nodes.filter((n) => n.kind === "notCitation").every((n) => n.points === 0 && n.year === null)).toBe(true);
  });
  it("leaves seeds with no junk unchanged", () => {
    const g = buildGraph(raw("1706.03762"), "1706.03762", { source: "fixture", s2Calls: 0 });
    expect(g.meta.skipped).toBeUndefined();
    expect(g.stats.refs).toBe(41);
  });
});
