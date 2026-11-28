import { seedGraphs } from "@/data/seeds";
import { buildLive } from "@/lib/build";
import { idFromSegments, parseArxiv } from "@/lib/parse";
import { S2Error } from "@/lib/s2";
import type { ApiError } from "@/lib/schema";

export const maxDuration = 25; // hard cap (SPEC)

const CACHE_OK = "public, s-maxage=2592000, stale-while-revalidate=604800";
const CACHE_LANES = "public, s-maxage=300";
const CACHE_404 = "public, s-maxage=3600";
let warm = false;

function err(status: number, body: ApiError, cache: string, extra: Record<string, string> = {}) {
  return Response.json(body, { status, headers: { "cache-control": cache, ...extra } });
}

/** GET /api/graph/[id]?depth=1 → Graph (MW.graph.build). */
export async function GET(req: Request, { params }: { params: Promise<{ id: string[] }> }) {
  const t0 = performance.now();
  const coldStart = !warm;
  warm = true;
  const raw = idFromSegments((await params).id);
  const depth = new URL(req.url).searchParams.get("depth");
  const log = (o: Record<string, unknown>) =>
    console.log(JSON.stringify({ route: "graph", id: raw, cold_start: coldStart, e2e_ms: Math.round(performance.now() - t0), rss_mb: Math.round(process.memoryUsage().rss / 1048576), cache: "MISS", ...o }));

  if (depth !== null && depth !== "1") return err(400, { error: "bad_id", message: "Only depth=1 is supported." }, "no-store");
  const p = parseArxiv(raw);
  if (!p.ok) { log({ status: 400 }); return err(400, { error: "bad_id", message: p.error }, "public, s-maxage=86400"); }

  const seed = seedGraphs[p.id];
  if (seed) { log({ status: 200, source: "seed", s2_calls: 0, nodes: seed.nodes.length }); return Response.json(seed, { headers: { "cache-control": CACHE_OK } }); }

  try {
    const { graph, s2 } = await buildLive(p.id);
    log({ status: 200, source: "live", s2_calls: s2.calls, s2_retries: s2.retries, s2_ms: Math.round(s2.ms), s2_trace: s2.trace.join(" "), nodes: graph.nodes.length, edges: graph.edges.length, branch_mode: graph.meta.branchMode });
    return Response.json(graph, { headers: { "cache-control": graph.meta.branchMode === "lanes" ? CACHE_LANES : CACHE_OK } });
  } catch (e) {
    if (e instanceof S2Error) {
      log({ status: e.kind === "not_found" ? 404 : e.kind === "busy" ? 503 : e.kind === "timeout" ? 504 : 502, s2_error: e.kind });
      if (e.kind === "not_found") return err(404, { error: "not_found", message: "Semantic Scholar hasn't indexed this paper yet." }, CACHE_404);
      if (e.kind === "busy") return err(503, { error: "upstream_busy", message: e.message, retryAfter: e.retryAfter ?? 10 }, "no-store", { "retry-after": String(e.retryAfter ?? 10) });
      if (e.kind === "timeout") return err(504, { error: "timeout", message: e.message }, "no-store");
      return err(502, { error: "upstream_error", message: e.message }, "no-store");
    }
    log({ status: 500, error: String(e) });
    return err(502, { error: "upstream_error", message: "Unexpected response from Semantic Scholar." }, "no-store");
  }
}
