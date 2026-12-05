import { describe, expect, it } from "vitest";
import { assignBranches, MISC_TOPIC_SHARE, titleWords } from "./branch";
import type { Node } from "./schema";

const node = (id: string, title: string, year: number, points = 1): Node => ({
  id, arxivId: null, title, short: title.slice(0, 20), year, authors: [], authorCount: 0, intents: [], primary: "untyped",
  influential: false, contexts: [], citationCount: null, points, branch: "misc", parent: null, lane: 0, plotted: true, resolved: true,
} as unknown as Node);

describe("MW.branch.assign topic grouping (sparse papers)", () => {
  it("titleWords drops stop and generic words and folds plurals", () => {
    expect([...titleWords("ChiMerge: Discretization of Numeric Attributes")].sort()).toEqual(["attribute", "chimerge", "discretization", "numeric"]);
    expect(titleWords("Deep Learning for Classification Models").size).toBe(0);
  });

  // optbinning-shaped: 1 citation edge among many references (2001.08025 had 1 edge, 89% misc before)
  const refs = [
    node("a", "Credit Risk Scorecards: Developing and Implementing Intelligent Credit Scoring", 2005, 3),
    node("b", "Metric Divergence Measures and Information Value in Credit Scoring", 2013),
    node("c", "Credit Scoring and Its Applications", 2002, 2),
    node("d", "ChiMerge: Discretization of Numeric Attributes", 1992, 2),
    node("e", "Multi-Interval Discretization of Continuous-Valued Attributes", 1993, 2),
    node("f", "Learning a Classification of Mixed-Integer Quadratic Programming Problems", 2017, 2),
    node("g", "LocalSolver 1.x: a black-box local-search solver for 0-1 programming", 2011),
    node("h", "LightGBM: A Highly Efficient Gradient Boosting Decision Tree", 2017, 2),
    node("i", "Points of Significance: Classification and regression trees", 2017, 2),
    node("j", "On Tools", 2012),
    node("k", "Half Reification and Flattening", 2011),
  ];
  const edges = new Map([["b", new Set(["a"])]]);
  const r = assignBranches(refs, edges);
  const by = Object.fromEntries(r.branches.map((b) => [b.id, b]));

  it("joins a named branch that shares a title word", () => {
    expect(r.nodes.find((n) => n.id === "c")!.branch).toBe(r.nodes.find((n) => n.id === "a")!.branch);
  });
  it("forms ~word/ topics, specific word on ties, marked kind topic", () => {
    expect(by["~discretization"]?.nodes.sort()).toEqual(["d", "e"]);
    expect(by["~programming"]?.nodes.sort()).toEqual(["f", "g"]);
    expect(by["~tree"]?.nodes.sort()).toEqual(["h", "i"]);
    for (const b of r.branches.filter((x) => x.id.startsWith("~"))) expect(b.kind).toBe("topic");
  });
  it("leaves unrelated titles in misc; stakes still sum to 1; lanes are 0..n-1 with misc last", () => {
    expect(by.misc.nodes.sort()).toEqual(["j", "k"]);
    expect(r.branches.reduce((s, b) => s + b.stake, 0)).toBeCloseTo(1, 9);
    expect(r.branches.map((b) => b.lane)).toEqual(r.branches.map((_, i) => i));
    expect(r.branches.at(-1)!.id).toBe("misc");
    for (const n of r.nodes) expect(r.branches.find((b) => b.id === n.branch)!.lane).toBe(n.lane);
  });
  it("does nothing when misc/ is at or under the threshold", () => {
    const dense = refs.slice(0, 4);
    const r2 = assignBranches(dense, new Map([["b", new Set(["a"])], ["c", new Set(["a"])], ["d", new Set(["c"])]]));
    expect(r2.branches.some((b) => b.kind === "topic")).toBe(false);
    expect(MISC_TOPIC_SHARE).toBe(0.35);
  });
});
