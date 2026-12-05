"use client";

import { useMemo } from "react";
import { layoutGraph } from "@/lib/layout";
import type { Graph, Primary } from "@/lib/schema";
import { branchColor } from "@/lib/site";
import { idLabel, nodeKey } from "@/lib/parse";

interface Props {
  g: Graph;
  sel: string | null;
  hov: string | null; // hovered branch id
  cutYear: number | null; // null = show everything incl. HEAD
  filter: Primary | null;
  showMerges: boolean;
  onPick: (id: string) => void;
  onHover: (branch: string | null) => void;
  onCheckout: (id: string) => void;
}

export function GitGraph({ g, sel, hov, cutYear, filter, showMerges, onPick, onHover, onCheckout }: Props) {
  const L = useMemo(() => layoutGraph(g), [g]);
  const color = useMemo(() => new Map(g.branches.map((b) => [b.id, branchColor(b.color)])), [g]);
  const revealW = cutYear === null ? L.width : L.xOf(cutYear) + 24;
  const headShown = cutYear === null;
  const nodes = g.nodes.filter((n) => n.plotted);
  const plottedIds = new Set(nodes.map((n) => n.id));
  const merges = showMerges ? g.merges.filter((m) => plottedIds.has(m.source) && plottedIds.has(m.target)) : [];
  const bases = hov ? [...new Set(g.convergence.filter((c) => c.mergeBase && (c.a === hov || c.b === hov)).map((c) => c.mergeBase as string))].filter((id) => plottedIds.has(id)) : [];
  const desc = `Git-style lineage graph: ${g.stats.branches} idea branches${g.stats.oldest ? ` from ${g.stats.oldest}` : ""} merging into ${g.head.title} at HEAD.`;

  return (
    <svg viewBox={`0 0 ${L.width} ${L.height}`} role="img" aria-label={desc}>
      <defs>
        <clipPath id="reveal"><rect className="reveal" x="0" y="0" height={L.height} width={revealW} /></clipPath>
      </defs>
      <g style={{ stroke: "var(--grid)" }}>
        {L.ticks.map((t) => <line key={t.year} x1={t.x} y1={30} x2={t.x} y2={L.height - 38} />)}
        <line x1={L.headX} y1={30} x2={L.headX} y2={L.height - 38} />
      </g>
      <g className="mono" fontSize="11" style={{ fill: "var(--mu)" }} textAnchor="middle">
        {L.ticks.map((t) => <text key={t.year} x={t.x} y={L.height - 18}>{t.year}</text>)}
        <text x={L.headX} y={L.height - 18}>HEAD</text>
      </g>
      <g clipPath="url(#reveal)" fill="none" strokeLinecap="round">
        {L.branches.map((b) => {
          const br = g.branches.find((x) => x.id === b.id)!;
          const w = b.misc ? 1.2 : br.stake >= 0.15 ? 3.5 : 2;
          const op = hov && hov !== b.id ? 0.15 : 1;
          return (
            <g key={b.id} className="fade" opacity={op} onMouseEnter={() => onHover(b.id)} onMouseLeave={() => onHover(null)}>
              <path d={b.d} stroke={color.get(b.id)} strokeWidth={w} strokeOpacity={0.5} strokeDasharray={b.misc ? "3 5" : undefined} />
              {!b.misc && <path className="flow" d={b.d} stroke={color.get(b.id)} strokeWidth={w} />}
              <text x={b.labelX} y={b.y - 9} className="mono" fontSize="11.5" fill={color.get(b.id)} stroke="none" textAnchor="start">{br.name}</text>
            </g>
          );
        })}
      </g>
      {merges.length > 0 && (
        <g clipPath="url(#reveal)" fill="none" data-merges={merges.length} pointerEvents="none">
          {merges.map((m) => {
            const a = L.nodes.get(m.source)!, b = L.nodes.get(m.target)!;
            const src = g.nodes.find((n) => n.id === m.source)!;
            const dim = hov && hov !== src.branch && hov !== g.nodes.find((n) => n.id === m.target)!.branch;
            const mx = (a.x + b.x) / 2;
            return <path key={m.source + ">" + m.target} d={`M${b.x},${b.y} C${mx},${b.y} ${mx},${a.y} ${a.x},${a.y}`} stroke={color.get(src.branch)} strokeWidth={1} strokeOpacity={dim ? 0.05 : m.crossBranch ? 0.45 : 0.25} strokeDasharray="2 4" />;
          })}
        </g>
      )}
      {nodes.map((n) => {
        const p = L.nodes.get(n.id)!;
        const shown = cutYear === null || (n.year as number) <= cutYear;
        const dim = (hov && hov !== n.branch) || (filter && n.primary !== filter);
        const on = sel === n.id;
        const c = color.get(n.branch);
        return (
          <g
            key={n.id}
            className="fade"
            opacity={!shown ? 0 : dim ? 0.18 : 1}
            style={{ cursor: "pointer" }}
            onClick={() => onPick(n.id)}
            onDoubleClick={() => { const k = nodeKey(n); if (k) onCheckout(k); }}
            onMouseEnter={() => onHover(n.branch)}
            onMouseLeave={() => onHover(null)}
            data-node={n.id}
          >
            <title>{`${n.title} (${n.year}) · ${n.branch}/ · +${n.points}`}</title>
            {on && <circle cx={p.x} cy={p.y} r={18} fill={c} fillOpacity={0.16} />}
            <circle cx={p.x} cy={p.y} r={p.r} fill={on ? c : "var(--panel)"} stroke={c} strokeWidth={n.branch === "misc" ? 1.5 : 2.5} />
            {p.label && <text x={p.x} y={p.y - 14} textAnchor="middle" fontSize="12.5" fontWeight="600" style={{ fill: "var(--tx)", paintOrder: "stroke", stroke: "var(--panel)", strokeWidth: 3 }}>{p.label}</text>}
          </g>
        );
      })}
      {bases.map((id) => {
        const p = L.nodes.get(id)!;
        return (
          <g key={"mb" + id} pointerEvents="none" data-merge-base={id}>
            <rect x={p.x - 9} y={p.y - 9} width={18} height={18} transform={`rotate(45 ${p.x} ${p.y})`} fill="none" style={{ stroke: "var(--ac)" }} strokeWidth={2} />
            <text x={p.x} y={p.y + 24} textAnchor="middle" className="mono" fontSize="10" style={{ fill: "var(--ac)" }}>merge-base</text>
          </g>
        );
      })}
      <g className="fade" opacity={headShown ? 1 : 0.12}>
        <circle cx={L.headX} cy={L.headY} r={24} style={{ fill: "var(--ac)" }} fillOpacity={0.18} />
        <circle cx={L.headX} cy={L.headY} r={13} style={{ fill: "var(--ac)" }} />
        <text x={L.headX} y={L.headY - 36} textAnchor="middle" fontSize="14" fontWeight="700" style={{ fill: "var(--tx)" }}>{g.head.title.split(":")[0].slice(0, 22)}</text>
        <text x={L.headX} y={L.headY + 40} textAnchor="middle" className="mono" fontSize="10.5" style={{ fill: "var(--ac)" }}>HEAD · {idLabel(g.head)}</text>
      </g>
    </svg>
  );
}
