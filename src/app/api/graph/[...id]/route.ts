import { seedGraphs } from "@/data/seeds";
import { buildLive, buildStored } from "@/lib/build";
import { idFromSegments, parseArxiv } from "@/lib/parse";
import { S2Error } from "@/lib/s2";
import type { ApiError } from "@/lib/schema";
import { getStore } from "@/lib/store";

export const maxDuration = 25; // hard cap (SPEC)

// CDN = short-term cache (1 day, ADR 0002). Long storage is the Blob store, so a CDN miss costs a Blob read, not a scrape.
const CACHE_OK = "public, s-maxage=86400, stale-while-revalidate=604800";
const CACHE_LANES = "public, s-maxage=300";
const CACHE_EMPTY = "public, s-maxage=3600"; // 0 references: recheck S2 hourly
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

  // Long storage first (BE.bundle.store). A store outage reads as a miss: the scrape below is the source of truth.
  const store = getStore();
  const tStore = performance.now();
  const stored = await store.get(p.id).catch((e: unknown) => { log({ store_error: "get", detail: String(e) }); return null; });
  const storeMs = Math.round(performance.now() - tStore);
  if (stored) {
    const graph = buildStored(stored, p.id);
    log({ status: 200, source: "stored", store: store.name, store_ms: storeMs, s2_calls: 0, nodes: graph.nodes.length, edges: graph.edges.length, branch_mode: graph.meta.branchMode });
    return Response.json(graph, { headers: { "cache-control": CACHE_OK } });
  }

  try {
    const { graph, raw, s2, oa } = await buildLive(p.id);
    // First scrape of this paper: save it. Not kept, so the next view re-scrapes:
    //  - lanes mode (ref edges missing: batch call throttled)
    //  - zero references (S2 indexed the paper but hasn't parsed its bibliography yet, e.g. 2609.00006 on 2026-12-01)
    const empty = raw.references.length === 0;
    let saved = false;
    if (graph.meta.branchMode === "branches" && !empty) {
      saved = await store.put(p.id, raw).then(() => store.name !== "off", (e: unknown) => { log({ store_error: "put", detail: String(e) }); return false; });
    }
    log({ status: 200, source: "live", store: store.name, store_ms: storeMs, saved, s2_calls: s2.calls, s2_retries: s2.retries, s2_ms: Math.round(s2.ms), s2_trace: s2.trace.join(" "), ...(oa ? { ref_source: raw.refSource ?? "s2", oa_calls: oa.calls, oa_ms: Math.round(oa.ms), oa_trace: oa.trace.join(" "), oa_error: oa.error } : {}), nodes: graph.nodes.length, edges: graph.edges.length, branch_mode: graph.meta.branchMode });
    return Response.json(graph, { headers: { "cache-control": graph.meta.branchMode === "lanes" ? CACHE_LANES : empty ? CACHE_EMPTY : CACHE_OK } });
  } catch (e) {
    if (e instanceof S2Error) {
      log({ status: e.kind === "not_found" ? 404 : e.kind === "busy" ? 503 : e.kind === "timeout" ? 504 : 502, s2_error: e.kind, store: store.name, store_ms: storeMs });
      if (e.kind === "not_found") return err(404, { error: "not_found", message: "Semantic Scholar hasn't indexed this paper yet." }, CACHE_404);
      if (e.kind === "busy") return err(503, { error: "upstream_busy", message: e.message, retryAfter: e.retryAfter ?? 10 }, "no-store", { "retry-after": String(e.retryAfter ?? 10) });
      if (e.kind === "timeout") return err(504, { error: "timeout", message: e.message }, "no-store");
      return err(502, { error: "upstream_error", message: e.message }, "no-store");
    }
    log({ status: 500, error: String(e) });
    return err(502, { error: "upstream_error", message: "Unexpected response from Semantic Scholar." }, "no-store");
  }
}
