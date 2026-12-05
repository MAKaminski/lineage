import { MAX_PAPERS, scanRepo, type RepoRef } from "@/lib/repo";
import type { RepoPaper, RepoPapers } from "@/lib/schema";
import { serveGraph } from "@/lib/serve-graph";
import { graphSvg } from "@/lib/svg";

/** Stop starting new live builds after this; the rest come back "skipped" (open them to build). Function cap is 60 s. */
export const BUDGET_MS = 40_000;

/**
 * MW.repo.papers: repo → arXiv ids (rule: regex over docs) → one MW.graph.build per id, sequential (S2 is 1 req/s).
 * Shared by GET /api/repo/[owner]/[name] and the MCP repo_map tool. Throws RepoError (not_found | upstream).
 */
export async function buildRepoPapers(ref: RepoRef, opts: { svg?: boolean; route?: string } = {}): Promise<RepoPapers> {
  const t0 = performance.now();
  const scan = await scanRepo(ref);
  const papers: RepoPaper[] = [];
  for (const id of scan.arxivIds.slice(0, MAX_PAPERS)) {
    const base = { arxivId: id, foundIn: scan.foundIn[id], title: null, year: null, refs: null, branches: [], svg: null };
    if (performance.now() - t0 > BUDGET_MS) { papers.push({ ...base, status: "skipped", message: "Not built yet: open it to map." }); continue; }
    const r = await serveGraph(id, null, opts.route ?? "repo.papers");
    if (!r.ok) { papers.push({ ...base, status: "error", message: r.error.message }); continue; }
    const g = r.graph;
    papers.push({
      ...base, status: "ok", message: null, title: g.head.title, year: g.head.year, refs: g.stats.refs,
      branches: g.branches.filter((b) => b.id !== "misc").sort((a, b) => b.stake - a.stake).slice(0, 4).map((b) => ({ name: b.name, stake: b.stake, color: b.color })),
      svg: opts.svg === false ? null : graphSvg(g),
    });
  }
  return {
    repo: scan.repo, papers, arxivIdsFound: scan.arxivIds.length, dois: scan.dois.slice(0, 20), filesRead: scan.filesRead,
    warnings: [...scan.warnings, ...(scan.arxivIds.length > MAX_PAPERS ? [`Showing the first ${MAX_PAPERS} of ${scan.arxivIds.length} arXiv papers found.`] : [])],
    meta: { schemaVersion: 1, ms: Math.round(performance.now() - t0) },
  };
}
