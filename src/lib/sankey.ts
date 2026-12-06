import type { Node, SankeyEdge } from "./schema";

/** MW.sankey.build — listed → resolved/unresolved/not a citation/duplicate → primary type → influential/not. Conserves by construction. */
export function buildSankey(nodes: Node[]): SankeyEdge[] {
  const out: SankeyEdge[] = [];
  const add = (from: string, to: string, value: number) => { if (value > 0) out.push({ from, to, value }); };
  const resolved = nodes.filter((n) => n.resolved);
  add("listed", "resolved", resolved.length);
  const junk = nodes.filter((n) => n.kind === "notCitation").length;
  const dup = nodes.filter((n) => n.kind === "duplicate").length;
  add("listed", "unresolved", nodes.length - resolved.length - junk - dup);
  add("listed", "not a citation", junk);
  add("listed", "duplicate", dup);
  for (const p of ["methodology", "result", "background", "untyped"] as const) {
    const ns = resolved.filter((n) => n.primary === p);
    add("resolved", p, ns.length);
    add(p, "influential", ns.filter((n) => n.influential).length);
    add(p, "not influential", ns.filter((n) => !n.influential).length);
  }
  return out;
}

/** Δ at every interior node (in − out). All zero = conserved. */
export function sankeyImbalance(edges: SankeyEdge[]): Record<string, number> {
  const bal: Record<string, number> = {};
  for (const e of edges) {
    bal[e.to] = (bal[e.to] ?? 0) + e.value;
    bal[e.from] = (bal[e.from] ?? 0) - e.value;
  }
  const sources = new Set(["listed"]);
  const sinks = new Set(["influential", "not influential", "unresolved", "not a citation", "duplicate"]);
  return Object.fromEntries(Object.entries(bal).filter(([k]) => !sources.has(k) && !sinks.has(k)));
}
