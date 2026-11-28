import type { Node, Primary, TimelineBucket } from "./schema";

/** MW.timeline.bucket — references per year, split by primary type. */
export function bucketTimeline(nodes: Node[]): TimelineBucket[] {
  const m = new Map<number, TimelineBucket>();
  for (const n of nodes) {
    if (n.year === null) continue;
    const b = m.get(n.year) ?? { year: n.year, count: 0, byPrimary: { methodology: 0, result: 0, background: 0, untyped: 0 } as Record<Primary, number> };
    b.count++;
    b.byPrimary[n.primary]++;
    m.set(n.year, b);
  }
  return [...m.values()].sort((a, b) => a.year - b.year);
}
