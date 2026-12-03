import { searchAuthors, OpenAlexError } from "@/lib/authors";
import type { ApiError } from "@/lib/schema";

export const maxDuration = 15;
const CACHE = "public, s-maxage=86400, stale-while-revalidate=604800";

const err = (status: number, body: ApiError, cache = "no-store") => Response.json(body, { status, headers: { "cache-control": cache } });

/** GET /api/author/search?q=<name> → AuthorCandidate[] (MW.author.search). */
export async function GET(req: Request) {
  const t0 = performance.now();
  const q = (new URL(req.url).searchParams.get("q") ?? "").trim();
  const log = (o: Record<string, unknown>) => console.log(JSON.stringify({ route: "author.search", q_len: q.length, e2e_ms: Math.round(performance.now() - t0), ...o }));
  if (q.length < 3 || q.length > 120) { log({ status: 400 }); return err(400, { error: "bad_id", message: "Type a name of 3 to 120 characters." }, "public, s-maxage=86400"); }
  try {
    const { candidates, stats } = await searchAuthors(q);
    log({ status: 200, candidates: candidates.length, oa_calls: stats.calls, oa_ms: Math.round(stats.ms) });
    return Response.json(candidates, { headers: { "cache-control": CACHE } });
  } catch (e) {
    const m = e instanceof OpenAlexError ? e : null;
    log({ status: m?.kind === "timeout" ? 504 : 503, oa_error: m ? `${m.kind}: ${m.message}` : String(e) });
    return err(m?.kind === "timeout" ? 504 : 503, { error: m?.kind === "timeout" ? "timeout" : "upstream_busy", message: "OpenAlex is not answering right now.", retryAfter: 10 });
  }
}
