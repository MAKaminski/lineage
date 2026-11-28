import { scalePoint } from "d3-scale";
import { curveBumpX, line } from "d3-shape";
import type { Graph } from "./schema";

/** FE.paper.render layout for log --graph: years on x (point scale), one lane per branch, HEAD on the right. */
export const W = 1100;
const X0 = 70, XMAX = 790, MERGE = 890, HEADX = 1010, TOP = 46;

export interface LaidNode { id: string; x: number; y: number; r: number; label: string | null }
export interface LaidBranch { id: string; d: string; y: number; labelX: number; misc: boolean }
export interface Layout { width: number; height: number; headX: number; headY: number; years: number[]; xOf: (y: number) => number; nodes: Map<string, LaidNode>; branches: LaidBranch[]; ticks: { year: number; x: number }[] }

const path = line<[number, number]>().curve(curveBumpX);

export function layoutGraph(g: Graph): Layout {
  const plotted = g.nodes.filter((n) => n.plotted);
  const years = [...new Set(plotted.map((n) => n.year as number))].sort((a, b) => a - b);
  const x = scalePoint<number>().domain(years).range([X0, XMAX]).padding(years.length > 1 ? 0.15 : 0.5);
  const xOf = (y: number) => x(y) ?? X0;
  const lanes = Math.max(1, g.branches.length);
  const gap = Math.max(52, Math.min(80, 440 / lanes));
  const laneY = (l: number) => TOP + l * gap + gap / 2;
  const height = TOP + lanes * gap + 50;
  const headY = laneY((lanes - 1) / 2);

  // nodes: spread same lane + year
  const groups = new Map<string, typeof plotted>();
  for (const n of plotted) {
    const k = `${n.lane}:${n.year}`;
    (groups.get(k) ?? groups.set(k, []).get(k)!).push(n);
  }
  const cell = years.length > 1 ? (XMAX - X0) / (years.length - 1 + 0.3) : 120;
  const perRow = Math.max(1, Math.floor((cell * 0.8) / 12)); // nodes that fit side by side in one year cell
  const nodes = new Map<string, LaidNode>();
  const labelIds = new Set<string>();
  for (const b of g.branches) {
    if (b.id === "misc") continue;
    const top = g.nodes.filter((n) => n.branch === b.id && n.plotted).sort((p, q) => q.points - p.points || (q.citationCount ?? 0) - (p.citationCount ?? 0))[0];
    if (top) labelIds.add(top.id);
  }
  for (const n of plotted.filter((n) => n.influential).sort((p, q) => q.points - p.points).slice(0, 6)) labelIds.add(n.id);
  for (const grp of groups.values()) {
    grp.sort((a, b) => b.points - a.points);
    const per = Math.max(perRow, Math.ceil(grp.length / 3)); // never more than 3 rows (stays inside the lane)
    const sx = Math.min(12, (cell * 0.85) / per);
    const rows = Math.ceil(grp.length / per);
    grp.forEach((n, i) => {
      const row = Math.floor(i / per), inRow = Math.min(per, grp.length - row * per), col = i % per;
      const off = (col - (inRow - 1) / 2) * sx;
      const dy = rows > 1 ? (row - (rows - 1) / 2) * 11 : 0;
      const misc = n.branch === "misc";
      nodes.set(n.id, {
        id: n.id,
        x: xOf(n.year as number) + off,
        y: laneY(n.lane) + dy,
        r: n.influential ? 8 : misc ? 4 : 5.5,
        label: labelIds.has(n.id) ? (n.short.length > 18 ? n.short.slice(0, 17) + "…" : n.short) : null,
      });
    });
  }

  const branches: LaidBranch[] = g.branches.map((b) => {
    const y = laneY(b.lane);
    const pts = b.nodes.map((id) => nodes.get(id)).filter((p): p is LaidNode => !!p);
    const firstX = pts.length ? Math.min(...pts.map((p) => p.x)) : XMAX;
    const fork = b.forkFrom ? nodes.get(b.forkFrom) : undefined;
    const seq: [number, number][] = [];
    if (fork && fork.x < firstX - 4) seq.push([fork.x, fork.y]);
    seq.push([firstX, y], [MERGE, y], [HEADX, headY]);
    return { id: b.id, d: path(seq) ?? "", y, labelX: XMAX + 16, misc: b.id === "misc" };
  });

  // year ticks: thin out so labels are ≥ 36 px apart
  const ticks: { year: number; x: number }[] = [];
  let lastX = -Infinity;
  years.forEach((yy, i) => {
    const xx = xOf(yy);
    if (xx - lastX >= 36 || i === years.length - 1) {
      if (i === years.length - 1 && xx - lastX < 36) ticks.pop();
      ticks.push({ year: yy, x: xx });
      lastX = xx;
    }
  });
  return { width: W, height, headX: HEADX, headY, years, xOf, nodes, branches, ticks };
}

/** Year buttons for replay: at most `max` evenly spaced years. */
export function replayStops(years: number[], max = 7): number[] {
  if (years.length <= max) return years;
  const out = new Set<number>();
  for (let i = 0; i < max; i++) out.add(years[Math.round((i * (years.length - 1)) / (max - 1))]);
  return [...out];
}
