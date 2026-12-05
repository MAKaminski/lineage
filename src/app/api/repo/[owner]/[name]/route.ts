import { parseRepo, RepoError } from "@/lib/repo";
import { buildRepoPapers } from "@/lib/repo-papers";
import type { ApiError } from "@/lib/schema";

export const maxDuration = 60;
// A repo's docs change rarely; a day of CDN cache matches papers (ADR 0002). Each paper's graph is already in Blob.
const CACHE = "public, s-maxage=86400, stale-while-revalidate=604800";

const err = (status: number, body: ApiError, cache = "no-store") => Response.json(body, { status, headers: { "cache-control": cache } });

/** GET /api/repo/[owner]/[name] → RepoPapers (MW.repo.papers). */
export async function GET(_req: Request, { params }: { params: Promise<{ owner: string; name: string }> }) {
  const t0 = performance.now();
  const { owner, name } = await params;
  const raw = `${decodeURIComponent(owner)}/${decodeURIComponent(name)}`;
  const log = (o: Record<string, unknown>) => console.log(JSON.stringify({ route: "repo.papers", id: raw, e2e_ms: Math.round(performance.now() - t0), ...o }));
  const ref = parseRepo(raw);
  if (!ref) { log({ status: 400 }); return err(400, { error: "bad_id", message: "Not a GitHub repository. Use owner/name." }, "public, s-maxage=86400"); }
  try {
    const r = await buildRepoPapers(ref);
    const partial = r.papers.some((p) => p.status !== "ok"); // skipped (budget) or a transient S2 error
    log({ status: 200, arxiv_ids: r.arxivIdsFound, papers_ok: r.papers.filter((p) => p.status === "ok").length, partial, dois: r.dois.length, files_read: r.filesRead });
    // Partial → short cache so the next view picks up the now-stored graphs.
    return Response.json(r, { headers: { "cache-control": partial ? "public, s-maxage=300" : CACHE } });
  } catch (e) {
    if (e instanceof RepoError && e.kind === "not_found") { log({ status: 404 }); return err(404, { error: "not_found", message: e.message }, "public, s-maxage=3600"); }
    log({ status: 503, error: String(e) });
    return err(503, { error: "upstream_busy", message: "GitHub is not answering right now.", retryAfter: 30 });
  }
}
