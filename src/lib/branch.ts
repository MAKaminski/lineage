import type { Branch, Node, Primary } from "./schema";
import { branchLabel } from "./normalize";

/** MW.branch.assign — git-style branches from reference-to-reference citations. */

export const MAX_BRANCHES = 6;
export const FORK_SHARE = 0.06;
const LANES_ORDER: Primary[] = ["methodology", "result", "background", "untyped"];

export function slug(s: string): string {
  const out = s
    .toLowerCase()
    .replace(/…/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 14)
    .replace(/-+$/g, "");
  return out || "branch";
}

export interface BranchResult {
  nodes: Node[];
  branches: Branch[];
  edges: { source: string; target: string }[];
  crossCitations: number;
  mode: "branches" | "lanes";
}

const yr = (n: Node) => n.year ?? Number.POSITIVE_INFINITY;

export function assignBranches(input: Node[], refEdges: Map<string, Set<string>> | null): BranchResult {
  const nodes = input.map((n) => ({ ...n }));
  const total = nodes.reduce((s, n) => s + n.points, 0) || 1;
  if (!refEdges) return lanes(nodes, total);

  const resolved = nodes.filter((n) => n.resolved);
  const byId = new Map(resolved.map((n) => [n.id, n]));
  const order = [...resolved].sort((a, b) => yr(a) - yr(b) || (b.citationCount ?? 0) - (a.citationCount ?? 0) || a.id.localeCompare(b.id));
  const rank = new Map(order.map((n, i) => [n.id, i]));

  let crossCitations = 0;
  for (const n of resolved) for (const t of refEdges.get(n.id) ?? []) if (t !== n.id && byId.has(t)) crossCitations++;

  // 1. parent = most recent earlier cited ref, influential first
  for (const n of order) {
    const cands = [...(refEdges.get(n.id) ?? [])]
      .map((id) => byId.get(id))
      .filter((p): p is Node => !!p && p.id !== n.id && rank.get(p.id)! < rank.get(n.id)! && (n.year === null || p.year === null || p.year <= n.year));
    cands.sort((a, b) => Number(b.influential) - Number(a.influential) || (b.year ?? -1) - (a.year ?? -1) || b.points - a.points);
    n.parent = cands[0]?.id ?? null;
  }

  // 2. subtree points; a child forks a new branch only if its subtree is substantial
  const children = new Map<string, Node[]>();
  for (const n of order) if (n.parent) (children.get(n.parent) ?? children.set(n.parent, []).get(n.parent)!).push(n);
  const sub = new Map<string, number>();
  for (const n of [...order].reverse()) sub.set(n.id, n.points + (children.get(n.id) ?? []).reduce((s, c) => s + sub.get(c.id)!, 0));
  const forkMin = Math.max(3, Math.round(total * FORK_SHARE));
  const cont = new Map<string, string>();
  for (const [p, kids] of children) {
    kids.sort((a, b) => sub.get(b.id)! - sub.get(a.id)! || yr(a) - yr(b) || rank.get(a.id)! - rank.get(b.id)!);
    cont.set(p, kids[0].id);
  }

  // 3. chains (a branch = a parent-linked group; small forks stay on their parent's branch)
  type Chain = { root: Node; nodes: Node[]; points: number; forkFrom: string | null; parentChain: Chain | null };
  const chainOf = new Map<string, Chain>();
  const chains: Chain[] = [];
  for (const n of order) {
    const p = n.parent;
    const pc = p ? chainOf.get(p) : undefined;
    if (pc && (cont.get(p!) === n.id || sub.get(n.id)! < forkMin)) {
      pc.nodes.push(n);
      pc.points += n.points;
      chainOf.set(n.id, pc);
    } else {
      const c: Chain = { root: n, nodes: [n], points: n.points, forkFrom: p, parentChain: pc ?? null };
      chains.push(c);
      chainOf.set(n.id, c);
    }
  }

  // 3b. keep at most MAX_BRANCHES: fold the smallest forks back into their parent chain, roots into misc
  const alive = new Set(chains);
  const resolveChain = (c: Chain): Chain => { let x = c; while (!alive.has(x) && x.parentChain) x = x.parentChain; return x; };
  const sortedSmall = [...chains].sort((a, b) => a.points - b.points || a.nodes.length - b.nodes.length);
  for (const c of sortedSmall) {
    const eligible = [...alive].filter((x) => x.nodes.length >= 2 || x.points >= 3);
    if (eligible.length <= MAX_BRANCHES && (c.nodes.length >= 2 || c.points >= 3)) break;
    if (!alive.has(c)) continue;
    alive.delete(c);
    if (c.parentChain) {
      const target = resolveChain(c.parentChain);
      if (alive.has(target)) {
        target.nodes.push(...c.nodes);
        target.points += c.points;
        for (const n of c.nodes) chainOf.set(n.id, target);
      }
    }
  }
  for (const n of order) { const c = chainOf.get(n.id)!; if (!alive.has(c)) chainOf.set(n.id, resolveChain(c)); }

  // 4. top chains become named branches; the rest is misc
  const ranked = [...alive].sort((a, b) => b.points - a.points || b.nodes.length - a.nodes.length || yr(a.root) - yr(b.root));
  const named = ranked.filter((c) => c.nodes.length >= 2 || c.points >= 3).slice(0, MAX_BRANCHES);
  const namedSet = new Set(named);
  const used = new Set<string>();
  const ids = new Map<Chain, string>();
  const labelNode = (c: Chain) => [...c.nodes].sort((a, b) => b.points - a.points || (b.citationCount ?? 0) - (a.citationCount ?? 0))[0];
  for (const c of named) {
    let s = slug(branchLabel(labelNode(c).title));
    let k = 2;
    while (used.has(s)) s = `${slug(branchLabel(labelNode(c).title)).slice(0, 12)}-${k++}`;
    used.add(s);
    ids.set(c, s);
  }
  const byLane = [...named].sort((a, b) => yr(a.root) - yr(b.root) || b.points - a.points);
  const laneOf = new Map(byLane.map((c, i) => [c, i]));
  const colorOf = new Map(named.map((c, i) => [c, i]));
  const miscLane = named.length;

  for (const n of nodes) {
    const c = n.resolved ? chainOf.get(n.id) : undefined;
    if (c && namedSet.has(c)) {
      n.branch = ids.get(c)!;
      n.lane = laneOf.get(c)!;
    } else {
      n.branch = "misc";
      n.lane = miscLane;
    }
  }

  const branches: Branch[] = byLane.map((c) => {
    const years = c.nodes.map((n) => n.year).filter((y): y is number => y !== null);
    const fork = c.forkFrom && byId.get(c.forkFrom);
    return {
      id: ids.get(c)!,
      name: ids.get(c)! + "/",
      lane: laneOf.get(c)!,
      color: colorOf.get(c)!,
      points: c.points,
      stake: c.points / total,
      nodes: c.nodes.map((n) => n.id),
      forkFrom: fork && fork.branch !== "misc" ? fork.id : null,
      firstYear: years.length ? Math.min(...years) : null,
      lastYear: years.length ? Math.max(...years) : null,
    };
  });
  const misc = nodes.filter((n) => n.branch === "misc");
  if (misc.length) branches.push(miscBranch(misc, miscLane, total));

  const edges = nodes.filter((n) => n.parent).map((n) => ({ source: n.id, target: n.parent! }));
  return { nodes, branches, edges, crossCitations, mode: "branches" };
}

function miscBranch(misc: Node[], lane: number, total: number): Branch {
  const pts = misc.reduce((s, n) => s + n.points, 0);
  const years = misc.map((n) => n.year).filter((y): y is number => y !== null);
  return {
    id: "misc", name: "misc/", lane, color: -1, points: pts, stake: pts / total,
    nodes: misc.map((n) => n.id), forkFrom: null,
    firstYear: years.length ? Math.min(...years) : null, lastYear: years.length ? Math.max(...years) : null,
  };
}

/** Degraded mode (batch call failed): lanes by citation type. */
function lanes(nodes: Node[], total: number): BranchResult {
  const present = LANES_ORDER.filter((p) => nodes.some((n) => n.primary === p));
  const branches: Branch[] = present.map((p, lane) => {
    const ns = nodes.filter((n) => n.primary === p);
    for (const n of ns) { n.branch = p; n.lane = lane; n.parent = null; }
    const pts = ns.reduce((s, n) => s + n.points, 0);
    const years = ns.map((n) => n.year).filter((y): y is number => y !== null);
    return {
      id: p, name: p + "/", lane, color: p === "untyped" ? -1 : lane, points: pts, stake: pts / total,
      nodes: ns.map((n) => n.id), forkFrom: null,
      firstYear: years.length ? Math.min(...years) : null, lastYear: years.length ? Math.max(...years) : null,
    };
  });
  return { nodes, branches, edges: [], crossCitations: 0, mode: "lanes" };
}

export function hhi(branches: Branch[]): number {
  return branches.reduce((s, b) => s + b.stake * b.stake, 0);
}
