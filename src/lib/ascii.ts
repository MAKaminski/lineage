import type { Graph } from "./schema";
import { pathOfKey } from "./parse";

/** Copy-as-ASCII: one line per named branch, newest first, merging into HEAD. */
export function toAscii(g: Graph): string {
  const named = g.branches.filter((b) => b.id !== "misc").sort((a, b) => (b.lastYear ?? 0) - (a.lastYear ?? 0));
  const short = g.head.title.includes(":") ? g.head.title.split(":")[0] : g.head.title.split(/\s+/).slice(0, 4).join(" ");
  const lines = [`*   HEAD  ${short} (${g.head.year ?? "?"})`, "|\\"];
  const w = Math.max(10, ...named.map((b) => b.name.length));
  named.forEach((b, i) => {
    const top = g.nodes.filter((n) => n.branch === b.id).sort((x, y) => y.points - x.points)[0];
    const label = (top?.short ?? "").slice(0, 22).padEnd(22);
    const prefix = i % 2 === 0 ? "| *" : "* |";
    lines.push(`${prefix} ${label} ${b.name.padEnd(w)} ${b.lastYear ?? ""}  ${(b.stake * 100).toFixed(1)}%`);
  });
  const misc = g.branches.find((b) => b.id === "misc");
  if (misc) lines.push(`|/  + ${misc.nodes.length} more in misc/`);
  lines.push(`lineage-graph.vercel.app${pathOfKey(g.head.key)}`);
  return lines.join("\n");
}
