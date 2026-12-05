import { layoutGraph } from "./layout";
import type { Graph } from "./schema";
import { branchColor } from "./site";
import { idLabel, nodeKey } from "./parse";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/**
 * FE.paper.svg: the log --graph as a static SVG string, for surfaces without React (the MCP App view in Claude).
 * Same layout (layoutGraph) and CSS variables as GitGraph.tsx; no hover/replay state. Nodes with an arXiv id carry
 * data-arxiv so the view can re-root on them.
 */
export function graphSvg(g: Graph): string {
  const L = layoutGraph(g);
  const color = new Map(g.branches.map((b) => [b.id, branchColor(b.color)]));
  const out: string[] = [];
  const desc = `Git-style lineage graph: ${g.stats.branches} idea branches${g.stats.oldest ? ` from ${g.stats.oldest}` : ""} merging into ${g.head.title} at HEAD.`;
  out.push(`<svg viewBox="0 0 ${L.width} ${L.height}" role="img" aria-label="${esc(desc)}" xmlns="http://www.w3.org/2000/svg">`);
  out.push(`<g style="stroke:var(--grid)">`);
  for (const t of L.ticks) out.push(`<line x1="${t.x}" y1="30" x2="${t.x}" y2="${L.height - 38}"/>`);
  out.push(`<line x1="${L.headX}" y1="30" x2="${L.headX}" y2="${L.height - 38}"/></g>`);
  out.push(`<g class="mono" font-size="11" style="fill:var(--mu)" text-anchor="middle">`);
  for (const t of L.ticks) out.push(`<text x="${t.x}" y="${L.height - 18}">${t.year}</text>`);
  out.push(`<text x="${L.headX}" y="${L.height - 18}">HEAD</text></g>`);
  out.push(`<g fill="none" stroke-linecap="round">`);
  for (const b of L.branches) {
    const br = g.branches.find((x) => x.id === b.id)!;
    const w = b.misc ? 1.2 : br.stake >= 0.15 ? 3.5 : 2;
    const c = color.get(b.id);
    out.push(`<g data-branch="${esc(b.id)}"><path d="${b.d}" stroke="${c}" stroke-width="${w}" stroke-opacity="0.5"${b.misc ? ` stroke-dasharray="3 5"` : ""}/>`);
    if (!b.misc) out.push(`<path class="flow" d="${b.d}" stroke="${c}" stroke-width="${w}"/>`);
    out.push(`<text x="${b.labelX}" y="${b.y - 9}" class="mono" font-size="11.5" fill="${c}" stroke="none">${esc(br.name)}</text></g>`);
  }
  out.push(`</g>`);
  for (const n of g.nodes.filter((x) => x.plotted)) {
    const p = L.nodes.get(n.id)!;
    const c = color.get(n.branch);
    out.push(`<g class="node"${nodeKey(n) ? ` data-arxiv="${esc(nodeKey(n)!)}" tabindex="0" role="link"` : ""}>`);
    out.push(`<title>${esc(`${n.title} (${n.year}) · ${n.branch}/ · +${n.points}${n.arxivId ? " · click to open its lineage" : ""}`)}</title>`);
    out.push(`<circle cx="${p.x}" cy="${p.y}" r="${p.r}" fill="var(--panel)" stroke="${c}" stroke-width="${n.branch === "misc" ? 1.5 : 2.5}"/>`);
    if (p.label) out.push(`<text x="${p.x}" y="${p.y - 14}" text-anchor="middle" font-size="12.5" font-weight="600" style="fill:var(--tx);paint-order:stroke;stroke:var(--panel);stroke-width:3">${esc(p.label)}</text>`);
    out.push(`</g>`);
  }
  out.push(`<circle cx="${L.headX}" cy="${L.headY}" r="24" style="fill:var(--ac)" fill-opacity="0.18"/>`);
  out.push(`<circle cx="${L.headX}" cy="${L.headY}" r="13" style="fill:var(--ac)"/>`);
  out.push(`<text x="${L.headX}" y="${L.headY - 36}" text-anchor="middle" font-size="14" font-weight="700" style="fill:var(--tx)">${esc(g.head.title.split(":")[0].slice(0, 22))}</text>`);
  out.push(`<text x="${L.headX}" y="${L.headY + 40}" text-anchor="middle" class="mono" font-size="10.5" style="fill:var(--ac)">HEAD · ${esc(idLabel(g.head))}</text>`);
  out.push(`</svg>`);
  return out.join("");
}
