import { fetchTimeline, isAuthorId, OpenAlexError } from "@/lib/authors";
import type { ApiError } from "@/lib/schema";

export const maxDuration = 25;
// An author's list grows slowly; a day of CDN cache matches papers (ADR 0002). Not stored in Blob: it changes over time.
const CACHE = "public, s-maxage=86400, stale-while-revalidate=604800";

const err = (status: number, body: ApiError, cache = "no-store") => Response.json(body, { status, headers: { "cache-control": cache } });

/** GET /api/author/[id] → AuthorTimeline (MW.author.timeline). id = OpenAlex author id, "A123…". */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const t0 = performance.now();
  const id = decodeURIComponent((await params).id).toUpperCase();
  const log = (o: Record<string, unknown>) => console.log(JSON.stringify({ route: "author.timeline", id, e2e_ms: Math.round(performance.now() - t0), ...o }));
  if (!isAuthorId(id)) { log({ status: 400 }); return err(400, { error: "bad_id", message: "Not an author id. Search by name instead." }, "public, s-maxage=86400"); }
  try {
    const { timeline, stats } = await fetchTimeline(id);
    log({ status: 200, works: timeline.stats.works, on_arxiv: timeline.stats.onArxiv, truncated: timeline.meta.truncated, oa_calls: stats.calls, oa_ms: Math.round(stats.ms), oa_trace: stats.trace.join(" ") });
    return Response.json(timeline, { headers: { "cache-control": CACHE } });
  } catch (e) {
    const m = e instanceof OpenAlexError ? e : null;
    if (m?.kind === "not_found") { log({ status: 404 }); return err(404, { error: "not_found", message: "OpenAlex has no author with this id." }, "public, s-maxage=3600"); }
    log({ status: m?.kind === "timeout" ? 504 : 503, oa_error: m ? `${m.kind}: ${m.message}` : String(e) });
    return err(m?.kind === "timeout" ? 504 : 503, { error: m?.kind === "timeout" ? "timeout" : "upstream_busy", message: "OpenAlex is not answering right now.", retryAfter: 10 });
  }
}
