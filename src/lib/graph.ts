import { assignBranches, hhi } from "./branch";
import { headOf, pointsOf, toNodes } from "./normalize";
import { rankPeople } from "./rank";
import { annotatePeople, assignMerges, mergeBases } from "./merge";
import { buildSankey } from "./sankey";
import { Graph, type Meta, type RawBundle, type Stats } from "./schema";
import { bucketTimeline } from "./timeline";

/** Pure core of MW.graph.build: raw S2 bundle → Graph. Same code for fixtures, live and seeds. */
export function buildGraph(raw: RawBundle, key: string, opts: { source: Meta["source"]; s2Calls: number }): Graph {
  const head = headOf(raw, key);
  const edgeMap = raw.refEdges ? new Map(raw.refEdges.map((e) => [e.id, new Set(e.refs)])) : null;
  const { nodes, branches, edges, crossCitations, mode } = assignBranches(toNodes(raw.references), edgeMap);
  const totalPoints = nodes.reduce((s, n) => s + n.points, 0);
  const junk = nodes.filter((n) => n.kind === "notCitation");
  const dups = nodes.filter((n) => n.kind === "duplicate");
  const skippedNodes = [...junk, ...dups];
  const cited = nodes.length - skippedNodes.length;
  const recovered = nodes.filter((n) => n.resolution === "title-match").length;

  const years = nodes.map((n) => n.year).filter((y): y is number => y !== null).sort((a, b) => a - b);
  const oldest = years[0] ?? null;
  const ages = head.year ? years.map((y) => head.year! - y).sort((a, b) => a - b) : [];
  const medianAge = ages.length ? (ages.length % 2 ? ages[(ages.length - 1) / 2] : (ages[ages.length / 2 - 1] + ages[ages.length / 2]) / 2) : null;
  const named = branches.filter((b) => b.id !== "misc").sort((a, b) => b.stake - a.stake);

  const stats: Stats = {
    refs: cited,
    resolved: nodes.filter((n) => n.resolved).length,
    influential: nodes.filter((n) => n.influential).length,
    branches: named.length,
    oldest,
    span: oldest !== null && head.year ? head.year - oldest : null,
    medianAge,
    top2Share: (named[0]?.stake ?? 0) + (named[1]?.stake ?? 0),
    hhi: hhi(branches),
    totalPoints,
    crossCitations,
  };

  const { merges } = assignMerges(nodes, edgeMap);
  const convergence = mode === "lanes" ? [] : mergeBases(nodes, branches, merges);

  const warnings: string[] = [];
  const gap = head.referenceCount !== null ? head.referenceCount - nodes.length : null;
  const refSource = raw.refSource ?? "s2";
  const provider = refSource === "openalex" ? "OpenAlex" : "Semantic Scholar";
  if (refSource === "openalex") warnings.push("Semantic Scholar has no references for this paper; they come from OpenAlex, which records no citing sentences or citation types.");
  if (recovered) warnings.push(`${recovered} reference${recovered === 1 ? "" : "s"} Semantic Scholar left detached ${recovered === 1 ? "was" : "were"} matched by exact title in OpenAlex.`);
  if (dups.length) warnings.push(`${dups.length} listed line${dups.length === 1 ? " repeats" : "s repeat"} another reference and score${dups.length === 1 ? "s" : ""} 0.`);
  if (junk.length) warnings.push(`${junk.length} listed line${junk.length === 1 ? " is" : "s are"} not citations (checklist or figure text) and score 0.`);
  if (gap) warnings.push(`${provider} lists ${head.referenceCount} references but returned ${nodes.length} (Δ ${gap}).`);
  if (stats.resolved < stats.refs) warnings.push(`${stats.resolved} of ${stats.refs} references resolved.`);
  if (mode === "lanes") warnings.push("Branches unavailable (upstream busy); showing lanes by citation type. Merges need the citation links, so none are drawn.");
  if (refSource === "s2" && nodes.length && nodes.every((n) => n.primary === "untyped")) warnings.push("Semantic Scholar has not labeled this paper's citations yet; all references are untyped.");

  return Graph.parse({
    head,
    nodes,
    edges,
    merges,
    convergence,
    branches,
    people: annotatePeople(rankPeople(nodes, head.authors, totalPoints), nodes, convergence),
    headAuthors: head.authors,
    timeline: bucketTimeline(nodes),
    sankey: buildSankey(nodes),
    stats,
    meta: { schemaVersion: 1, depth: 1, source: opts.source, branchMode: mode, s2Calls: opts.s2Calls, referenceCountGap: gap, warnings, ...(refSource === "openalex" ? { refSource } : {}), ...(skippedNodes.length ? { skipped: { notCitation: junk.length, ...(dups.length ? { duplicate: dups.length } : {}), pointsRemoved: skippedNodes.reduce((s, n) => s + pointsOf(n.influential, n.primary), 0) } } : {}), ...(recovered ? { recovered } : {}) },
  });
}
