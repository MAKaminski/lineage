import { toAscii } from "@/lib/ascii";
import type { Graph } from "@/lib/schema";
import { SITE } from "@/lib/site";
import { graphSvg } from "@/lib/svg";
import { pathOfKey, sourceLabel } from "@/lib/parse";

export type PaperTab = "graph" | "blame" | "stakes";

/** structuredContent of the paper_* tools: what the in-chat view draws. A view model of Graph, not the whole Graph (~47 KB → ~12 KB). */
export interface PaperViewModel {
  tab: PaperTab;
  key: string; // arXiv id or "s2:<hex>": pass back to paper_map
  arxivId: string | null;
  title: string;
  year: number | null;
  authors: string;
  url: string;
  stats: { refs: number; resolved: number; influential: number; branches: number; oldest: number | null; hhi: number; top2Share: number };
  svg: string;
  branches: { id: string; name: string; color: number; points: number; stake: number; count: number }[];
  people: { name: string; score: number; papers: number; stake: number; math: string }[];
  warnings: string[];
}

const pct = (x: number) => (x * 100).toFixed(1) + "%";

export function paperViewModel(g: Graph, tab: PaperTab): PaperViewModel {
  const names = g.head.authors.map((a) => a.name);
  return {
    tab,
    key: g.head.key,
    arxivId: g.head.arxivId,
    title: g.head.title,
    year: g.head.year,
    authors: names.length > 3 ? `${names.slice(0, 3).join(", ")} +${names.length - 3}` : names.join(", "),
    url: `${SITE.url}${pathOfKey(g.head.key)}`,
    stats: { refs: g.stats.refs, resolved: g.stats.resolved, influential: g.stats.influential, branches: g.stats.branches, oldest: g.stats.oldest, hhi: g.stats.hhi, top2Share: g.stats.top2Share },
    svg: graphSvg(g),
    branches: [...g.branches].sort((a, b) => b.stake - a.stake).map((b) => ({ id: b.id, name: b.name, color: b.color, points: b.points, stake: b.stake, count: b.nodes.length })),
    people: g.people.slice(0, 12).map((p) => ({ name: p.name, score: p.score, papers: p.papers, stake: p.stake, math: p.math })),
    warnings: g.meta.warnings,
  };
}

/** The text the model reads (content[0]). Short: the view carries the picture, the model gets the facts. */
export function paperText(g: Graph, tab: PaperTab): string {
  const head = `${g.head.title} (${g.head.year ?? "?"}), ${sourceLabel(g.head)}: ${g.stats.refs} references, ${g.stats.resolved} resolved, ${g.stats.branches} idea branches, HHI ${g.stats.hhi.toFixed(2)}.`;
  const link = `Full view: ${SITE.url}${pathOfKey(g.head.key)}`;
  if (tab === "blame") {
    const rows = g.people.slice(0, 10).map((p, i) => `${i + 1}. ${p.name}: ${p.score} pts over ${p.papers} paper(s), ${pct(p.stake)} (${p.math})`);
    return [head, "", "blame: who the lineage traces back to", ...rows, "", link].join("\n");
  }
  if (tab === "stakes") {
    const rows = [...g.branches].sort((a, b) => b.stake - a.stake).map((b) => `${b.name.padEnd(22)} ${pct(b.stake).padStart(6)}  ${b.points} pts, ${b.nodes.length} refs`);
    return [head, "", "stakes: share of the paper each idea branch owns (points = 1 + 2·influential + 1·methodology)", ...rows, "", link].join("\n");
  }
  return [head, "", toAscii(g)].join("\n");
}
