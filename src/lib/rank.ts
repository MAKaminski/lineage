import type { Author, Node, Person } from "./schema";

/** MW.people.rank — score = Σ points over each author's papers in the lineage. HEAD authors listed apart. */
export function rankPeople(nodes: Node[], headAuthors: Author[], totalPoints: number, top = 25): Person[] {
  const headIds = new Set(headAuthors.map((a) => a.authorId).filter(Boolean));
  const headNames = new Set(headAuthors.map((a) => a.name.toLowerCase()));
  type Acc = { authorId: string | null; name: string; score: number; terms: string[]; shorts: string[]; byBranch: Map<string, number> };
  const acc = new Map<string, Acc>();
  for (const n of nodes) {
    const term = `(1+${n.influential ? 2 : 0}+${n.primary === "methodology" ? 1 : 0})`;
    for (const a of n.authors) {
      if ((a.authorId && headIds.has(a.authorId)) || headNames.has(a.name.toLowerCase())) continue;
      const key = a.authorId ?? `name:${a.name.toLowerCase()}`;
      const e: Acc = acc.get(key) ?? { authorId: a.authorId, name: a.name, score: 0, terms: [], shorts: [], byBranch: new Map() };
      e.score += n.points;
      e.terms.push(term);
      e.shorts.push(n.short);
      e.byBranch.set(n.branch, (e.byBranch.get(n.branch) ?? 0) + n.points);
      acc.set(key, e);
    }
  }
  const total = totalPoints || 1;
  return [...acc.values()]
    .sort((a, b) => b.score - a.score || b.terms.length - a.terms.length || a.name.localeCompare(b.name))
    .slice(0, top)
    .map((e) => {
      const branch = [...e.byBranch.entries()].sort((a, b) => b[1] - a[1] || (a[0] === "misc" ? 1 : -1))[0][0];
      const shown = e.terms.slice(0, 4).join(" + ") + (e.terms.length > 4 ? ` + ${e.terms.length - 4} more` : "");
      return {
        authorId: e.authorId,
        name: e.name,
        score: e.score,
        papers: e.terms.length,
        paperShorts: e.shorts,
        branch,
        stake: e.score / total,
        math: `${shown} = ${e.score}`,
      };
    });
}
