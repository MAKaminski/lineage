import type { Graph } from "./schema";

type G = Pick<Graph, "convergence" | "nodes" | "merges" | "meta">;

/** FE text for `paper merges` (CLI + MCP share it): branch A · branch B · merge-base (year) · shared. No runtime imports (bin/ runs it raw). */
export function mergesText(g: G): string[] {
  if (g.meta.branchMode === "lanes") return ["Merges need the citation links between references, which were unavailable (lanes mode). Reload in a few minutes."];
  if (!g.convergence.length) return ["Fewer than two idea branches, so nothing to converge."];
  const byId = new Map(g.nodes.map((n) => [n.id, n]));
  const rows = [...g.convergence].sort((x, y) => Number(!!y.mergeBase) - Number(!!x.mergeBase) || y.shared - x.shared);
  const lines = [`${"branch A".padEnd(16)} ${"branch B".padEnd(16)} ${"merge-base (year)".padEnd(46)} shared`];
  for (const c of rows) {
    const n = c.mergeBase ? byId.get(c.mergeBase) : null;
    const base = n ? `${n.title.length > 38 ? n.title.slice(0, 37) + "…" : n.title} (${n.year ?? "?"})` : "independent at depth 1";
    lines.push(`${(c.a + "/").padEnd(16)} ${(c.b + "/").padEnd(16)} ${base.padEnd(46)} ${String(c.shared).padStart(6)}`);
  }
  const k = rows.filter((c) => c.mergeBase).length;
  lines.push(`… ${k} of ${rows.length} pairs converge · ${rows.length - k} independent at depth 1 · ${g.merges.length} merge edges`);
  return lines;
}
