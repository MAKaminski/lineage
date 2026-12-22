import { seedGraphs } from "@/data/seeds";
import { buildLive, buildStored, nameAuthors, needsNames } from "@/lib/build";
import { parsePaper } from "@/lib/parse";
import { s2Client, S2Error } from "@/lib/s2";
import type { ApiError, Graph } from "@/lib/schema";
import { getStore, memoPath, type BundleStore } from "@/lib/store";
import { bundleClass, isFresh } from "@/lib/freshness";

// CDN = short-term cache (1 day, ADR 0002). Long storage is the Blob store, so a CDN miss costs a Blob read, not a scrape.
export const CACHE_OK = "public, s-maxage=86400, stale-while-revalidate=604800";
const CACHE_LANES = "public, s-maxage=300";
const CACHE_EMPTY = "public, s-maxage=3600"; // 0 references: recheck S2 hourly
const CACHE_404 = "public, s-maxage=3600";
let warm = false;

export type GraphResult =
  | { ok: true; status: 200; graph: Graph; cache: string }
  | { ok: false; status: number; error: ApiError; cache: string; headers?: Record<string, string> };

const fail = (status: number, error: ApiError, cache: string, headers?: Record<string, string>): GraphResult => ({ ok: false, status, error, cache, headers });

/** MW.graph.build: seed → long storage → live scrape. Shared by GET /api/graph/[id] and the MCP paper_* tools. */
export async function serveGraph(raw: string, depth: string | null = null, route = "graph", fetchImpl: typeof fetch = fetch): Promise<GraphResult> {
  const t0 = performance.now();
  const coldStart = !warm;
  warm = true;
  const log = (o: Record<string, unknown>) =>
    console.log(JSON.stringify({ route, id: raw, cold_start: coldStart, e2e_ms: Math.round(performance.now() - t0), rss_mb: Math.round(process.memoryUsage().rss / 1048576), cache: "MISS", ...o }));

  if (depth !== null && depth !== "1") return fail(400, { error: "bad_id", message: "Only depth=1 is supported." }, "no-store");
  const p = parsePaper(raw);
  if (!p.ok) { log({ status: 400 }); return fail(400, { error: "bad_id", message: p.error }, "public, s-maxage=86400"); }

  const store = getStore();
  const memo = (path: string) => (store.getMemo ? store.getMemo(path).catch(() => null) : Promise.resolve(null));
  const remember = (path: string, key?: string | null) => store.putMemo?.(path, { at: new Date().toISOString(), ...(key !== undefined ? { key } : {}) }).catch(() => {});

  // OPP-2.1: a DOI resolves to the paper's arXiv id (if it has one) or its S2 id. ADR 0015: the answer is remembered (90 d; "no such DOI" 1 d).
  let key = p.key;
  if (p.kind === "doi") {
    const known = await memo(memoPath.doi(p.id));
    if (known && isFresh(known.at, known.key ? "doi" : "miss")) {
      if (!known.key) { log({ status: 404, doi: p.id, source: "memo", s2_calls: 0 }); return fail(404, { error: "not_found", message: `Semantic Scholar has no paper with DOI ${p.id}.` }, CACHE_404); }
      key = known.key;
    } else {
      try {
        const hit = await s2Client(undefined, fetchImpl).paper(`DOI:${p.id}`);
        const ax = (hit.externalIds as Record<string, unknown> | undefined)?.ArXiv;
        key = typeof ax === "string" && ax ? ax : `s2:${hit.paperId as string}`;
        await remember(memoPath.doi(p.id), key);
      } catch (e) {
        if (e instanceof S2Error && e.kind === "not_found") { await remember(memoPath.doi(p.id), null); log({ status: 404, doi: p.id }); return fail(404, { error: "not_found", message: `Semantic Scholar has no paper with DOI ${p.id}.` }, CACHE_404); }
        if (known?.key) key = known.key; // stale mapping beats an error
        else return upstreamFail(e, log, "n/a", 0);
      }
    }
  }

  const seed = seedGraphs[key];
  if (seed) { log({ status: 200, source: "seed", s2_calls: 0, nodes: seed.nodes.length }); return { ok: true, status: 200, graph: seed, cache: CACHE_OK }; }

  // Long storage first (BE.bundle.store). A store outage reads as a miss: the scrape below is the source of truth.
  // ADR 0015: a stored answer inside its freshness window is served with 0 S2 calls (complete 90 d, 0 refs 1 d, lanes 1 h).
  const tStore = performance.now();
  let stored = await store.get(key).catch((e: unknown) => { log({ store_error: "get", detail: String(e) }); return null; });
  const storeMs = Math.round(performance.now() - tStore);
  const servedStored = (why: "stored" | "stale") => {
    const graph = buildStored(stored!, key);
    const cls = bundleClass(stored!);
    log({ status: 200, source: why, store: store.name, store_ms: storeMs, s2_calls: 0, fetched_at: stored!.fetchedAt, fresh_class: cls, nodes: graph.nodes.length, edges: graph.edges.length, branch_mode: graph.meta.branchMode });
    return { ok: true as const, status: 200 as const, graph, cache: why === "stale" ? CACHE_LANES : cls === "lanes" ? CACHE_LANES : cls === "empty" ? CACHE_EMPTY : CACHE_OK };
  };
  if (stored && isFresh(stored.fetchedAt, bundleClass(stored))) {
    if (needsNames(stored)) { // bundles saved before MW.author.names: fill in once, no S2 call
      stored = await nameAuthors(stored, key, fetchImpl);
      if (stored.namesAt) await store.put(key, stored).catch(() => {});
    }
    return servedStored("stored");
  }

  // "Not indexed yet" is remembered for 1 d, so a paper S2 lacks (and its brief page) doesn't re-ask on every view.
  if (!stored) {
    const miss = await memo(memoPath.miss(key));
    if (miss && isFresh(miss.at, "miss")) { log({ status: 404, source: "memo", s2_calls: 0 }); return fail(404, { error: "not_found", message: "Semantic Scholar hasn't indexed this paper yet." }, CACHE_404); }
  }

  try {
    const { graph, raw: scraped, s2, oa, recover } = await buildLive(key, undefined, fetchImpl);
    const bundle = { ...scraped, fetchedAt: new Date().toISOString() };
    const empty = bundle.references.length === 0;
    // Every S2 answer is kept (ADR 0015), so the next view inside its window makes 0 calls.
    // An incomplete answer (lanes / 0 refs) never overwrites a complete one: serve the older complete bundle instead.
    if (stored && bundleClass(stored) === "complete" && bundleClass(bundle) !== "complete") return servedStored("stale");
    const saved = await store.put(key, bundle).then(() => store.name !== "off", (e: unknown) => { log({ store_error: "put", detail: String(e) }); return false; });
    log({ status: 200, source: "live", store: store.name, store_ms: storeMs, saved, s2_calls: s2.calls, s2_retries: s2.retries, s2_ms: Math.round(s2.ms), s2_trace: s2.trace.join(" "), ...(oa ? { ref_source: bundle.refSource ?? "s2", oa_calls: oa.calls, oa_ms: Math.round(oa.ms), oa_trace: oa.trace.join(" "), oa_error: oa.error } : {}), ...(recover ? { rec_calls: recover.calls, rec_ms: Math.round(recover.ms), rec_recovered: recover.recovered, rec_duplicates: recover.duplicates, rec_misses: recover.misses, rec_errors: recover.errors } : {}), nodes: graph.nodes.length, edges: graph.edges.length, branch_mode: graph.meta.branchMode });
    return { ok: true, status: 200, graph, cache: graph.meta.branchMode === "lanes" ? CACHE_LANES : empty ? CACHE_EMPTY : CACHE_OK };
  } catch (e) {
    if (stored) return servedStored("stale"); // past its window and S2 is down or busy: the old answer beats an error
    if (e instanceof S2Error && e.kind === "not_found") await rememberMiss(store, key);
    return upstreamFail(e, log, store.name, storeMs);
  }
}

const rememberMiss = (store: BundleStore, key: string) => store.putMemo?.(memoPath.miss(key), { at: new Date().toISOString() }).catch(() => {});

function upstreamFail(e: unknown, log: (o: Record<string, unknown>) => void, storeName: string, storeMs: number): GraphResult {
  if (e instanceof S2Error) {
    log({ status: e.kind === "not_found" ? 404 : e.kind === "busy" ? 503 : e.kind === "timeout" ? 504 : 502, s2_error: e.kind, store: storeName, store_ms: storeMs });
    if (e.kind === "not_found") return fail(404, { error: "not_found", message: "Semantic Scholar hasn't indexed this paper yet." }, CACHE_404);
    if (e.kind === "busy") return fail(503, { error: "upstream_busy", message: e.message, retryAfter: e.retryAfter ?? 10 }, "no-store", { "retry-after": String(e.retryAfter ?? 10) });
    if (e.kind === "timeout") return fail(504, { error: "timeout", message: e.message }, "no-store");
    return fail(502, { error: "upstream_error", message: e.message }, "no-store");
  }
  log({ status: 500, error: String(e) });
  return fail(502, { error: "upstream_error", message: "Unexpected response from Semantic Scholar." }, "no-store");
}
