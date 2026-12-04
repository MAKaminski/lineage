import { describe, expect, it } from "vitest";
import { seedGraphs } from "@/data/seeds";
import { graphSvg } from "./svg";

describe("graphSvg (FE.paper.svg)", () => {
  const g = seedGraphs["1706.03762"];
  const svg = graphSvg(g);
  it("draws every plotted node and every branch", () => {
    expect((svg.match(/<g class="node"/g) ?? []).length).toBe(g.nodes.filter((n) => n.plotted).length);
    expect((svg.match(/data-branch=/g) ?? []).length).toBe(g.branches.length);
  });
  it("arXiv nodes are clickable links; text is escaped", () => {
    expect((svg.match(/data-arxiv="/g) ?? []).length).toBe(g.nodes.filter((n) => n.plotted && n.arxivId).length);
    expect(svg).not.toMatch(/<title>[^<]*[<>][^<]*<\/title>/);
  });
});
