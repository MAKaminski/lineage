import type { Branch, Convergence, Merge, Node, Person } from "./schema";

/**
 * MW.merge.assign + MW.merge.base (issue #9, ADR 0008) — Tier 0 rules, 0 new upstream calls.
 *
 * MW.branch.assign keeps one parent per reference. Every other in-set citation that points back in time
 * (target.year ≤ source.year) is a merge. Parents are untouched, so stakes and HHI do not move.
 * Tie-out: parents + merges + forward = in-set ref→ref edges (forward = the target is newer than the citer).
 */

export function assignMerges(nodes: Node[], refEdges: Map<string, Set<string>> | null): { merges: Merge[]; forward: number } {
  if (!refEdges) return { merges: [], forward: 0 };
  const byId = new Map(nodes.filter((n) => n.resolved).map((n) => [n.id, n]));
  const merges: Merge[] = [];
  let forward = 0;
  for (const s of byId.values()) {
    for (const tid of refEdges.get(s.id) ?? []) {
      const t = byId.get(tid);
      if (!t || t.id === s.id || t.id === s.parent) continue;
      if (s.year !== null && t.year !== null && t.year > s.year) { forward++; continue; }
      merges.push({ source: s.id, target: t.id, crossBranch: s.branch !== t.branch });
    }
  }
  merges.sort((a, b) => a.source.localeCompare(b.source) || a.target.localeCompare(b.target));
  return { merges, forward };
}

/** Per named-branch pair: the most recent node both branches reach (ties → more points), or null = independent. */
export function mergeBases(nodes: Node[], branches: Branch[], merges: Merge[]): Convergence[] {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const back = new Map<string, string[]>();
  const link = (s: string, t: string) => (back.get(s) ?? back.set(s, []).get(s)!).push(t);
  for (const n of nodes) if (n.parent) link(n.id, n.parent);
  for (const m of merges) link(m.source, m.target);

  const closure = (b: Branch) => {
    const seen = new Set<string>();
    const stack = [...b.nodes];
    while (stack.length) {
      const id = stack.pop()!;
      if (seen.has(id)) continue;
      seen.add(id);
      for (const t of back.get(id) ?? []) stack.push(t);
    }
    return seen;
  };
  const named = branches.filter((b) => b.id !== "misc");
  const anc = new Map(named.map((b) => [b.id, closure(b)]));
  const out: Convergence[] = [];
  for (let i = 0; i < named.length; i++) {
    for (let j = i + 1; j < named.length; j++) {
      const A = anc.get(named[i].id)!, B = anc.get(named[j].id)!;
      const shared = [...A].filter((id) => B.has(id)).map((id) => byId.get(id)!).filter(Boolean);
      shared.sort((x, y) => (y.year ?? -1) - (x.year ?? -1) || y.points - x.points || x.id.localeCompare(y.id));
      out.push({ a: named[i].id, b: named[j].id, mergeBase: shared[0]?.id ?? null, shared: shared.length });
    }
  }
  return out;
}

/** MW.people.rank extension: branches[] per person and the merge-base of their top two named branches. Score unchanged. */
export function annotatePeople(people: Person[], nodes: Node[], convergence: Convergence[]): Person[] {
  const conv = new Map(convergence.map((c) => [[c.a, c.b].sort().join("|"), c.mergeBase]));
  return people.map((p) => {
    const pts = new Map<string, number>();
    for (const n of nodes) if (n.authors.some((a) => (p.authorId ? a.authorId === p.authorId : a.name.toLowerCase() === p.name.toLowerCase()))) pts.set(n.branch, (pts.get(n.branch) ?? 0) + n.points);
    const branches = [...pts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([b]) => b);
    const top = branches.filter((b) => b !== "misc").slice(0, 2);
    const mergeBase = top.length === 2 ? conv.get([...top].sort().join("|")) ?? null : null;
    return { ...p, branches, ...(top.length === 2 ? { mergeBase } : {}) };
  });
}
