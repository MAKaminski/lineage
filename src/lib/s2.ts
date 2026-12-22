/** MW.s2.fetch — Semantic Scholar Graph API client. Key optional: x-api-key only when S2_API_KEY is set. */

const BASE = process.env.S2_BASE_URL ?? "https://api.semanticscholar.org/graph/v1";
export const REF_FIELDS = "contexts,intents,isInfluential,paperId,title,year,authors,externalIds,citationCount";
export const BATCH_FIELDS = "title,year,authors,externalIds,referenceCount,publicationDate,references.paperId";
const BATCH_MAX = 500;

export type S2Kind = "not_found" | "busy" | "upstream" | "timeout";
export class S2Error extends Error {
  constructor(public kind: S2Kind, message: string, public retryAfter?: number) {
    super(message);
  }
}

export interface RetryPolicy {
  retries: number;
  backoffMs: (attempt: number) => number; // attempt = 1..retries
  timeoutMs: number;
  maxRetryAfterMs: number;
}
/** Request path: 2 retries, 1 s then 2 s (SPEC). */
export const REQUEST_POLICY: RetryPolicy = { retries: 2, backoffMs: (a) => a * 1000, timeoutMs: 8000, maxRetryAfterMs: 5000 };
/** seeds:build: 6 retries at 3 s × attempt (FINDINGS §4). */
export const SEED_POLICY: RetryPolicy = { retries: 6, backoffMs: (a) => a * 3000, timeoutMs: 20000, maxRetryAfterMs: 30000 };

export interface S2Stats { calls: number; ms: number; retries: number; trace: string[] }

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function s2Headers(): Record<string, string> {
  const h: Record<string, string> = { accept: "application/json" };
  const key = process.env.S2_API_KEY;
  if (key) h["x-api-key"] = key;
  return h;
}

/**
 * A keyed S2 client is limited to 1 request/second, strictly: firing call 2 right after call 1 returns
 * gets a 429 (measured 2026-11-28: 9/10 keyed builds retried). So with a key, successive calls within one
 * build start ≥ 1,050 ms apart. The keyless shared pool has no per-client rate, so no pacing there.
 */
export const KEYED_MIN_INTERVAL_MS = 1050;
export const minIntervalMs = () => (process.env.S2_API_KEY ? KEYED_MIN_INTERVAL_MS : 0);

interface Pacer { last: number; interval: number }
async function pace(p: Pacer) {
  const wait = p.last + p.interval - performance.now();
  if (p.last > 0 && wait > 0) await sleep(wait);
  p.last = performance.now();
}

async function call<T>(url: string, init: RequestInit, policy: RetryPolicy, stats: S2Stats, fetchImpl: typeof fetch, pacer: Pacer): Promise<T> {
  let lastRetryAfter: number | undefined;
  for (let attempt = 0; ; attempt++) {
    await pace(pacer);
    const t0 = performance.now();
    let res: Response;
    try {
      stats.calls++;
      res = await fetchImpl(url, { ...init, headers: { ...s2Headers(), ...(init.headers ?? {}) }, signal: AbortSignal.timeout(policy.timeoutMs) });
    } catch (e) {
      stats.ms += performance.now() - t0;
      const timeout = e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError");
      if (attempt < policy.retries) { stats.retries++; await sleep(policy.backoffMs(attempt + 1)); continue; }
      throw new S2Error(timeout ? "timeout" : "upstream", `Semantic Scholar ${timeout ? "timed out" : "unreachable"}: ${String(e)}`);
    }
    const dt = Math.round(performance.now() - t0);
    stats.ms += dt;
    const label = url.includes("/batch") ? "batch" : url.includes("/references") ? "refs" : "paper";
    stats.trace.push(`${label}:${res.status}:${dt}ms${res.status === 429 ? `:ra=${res.headers.get("retry-after") ?? "-"}` : ""}`);
    if (res.ok) return (await res.json()) as T;
    if (res.status === 404) throw new S2Error("not_found", "Semantic Scholar has not indexed this paper.");
    if (res.status === 400) {
      const body = await res.text();
      throw new S2Error("not_found", `Semantic Scholar rejected the id: ${body.slice(0, 200)}`);
    }
    const ra = Number(res.headers.get("retry-after"));
    lastRetryAfter = Number.isFinite(ra) && ra > 0 ? ra : undefined;
    const retryable = res.status === 429 || res.status >= 500;
    if (retryable && attempt < policy.retries) {
      stats.retries++;
      const wait = Math.min(Math.max(policy.backoffMs(attempt + 1), (lastRetryAfter ?? 0) * 1000), policy.maxRetryAfterMs);
      await sleep(wait);
      continue;
    }
    if (res.status === 429) throw new S2Error("busy", "Semantic Scholar is rate-limiting right now.", lastRetryAfter ?? 10);
    throw new S2Error("upstream", `Semantic Scholar returned ${res.status}.`);
  }
}

/** Paper key (arXiv id, "s2:<hex>", "doi:<doi>") → S2 selector. */
export function selectorOf(key: string): string {
  if (key.startsWith("s2:")) return key.slice(3);
  if (key.startsWith("doi:")) return `DOI:${key.slice(4)}`;
  return `ARXIV:${key}`;
}
/** Keep the selector prefix and the DOI's "/" readable; encode everything else. */
const encodeSel = (sel: string) => sel.split("/").map((x) => encodeURIComponent(x).replace(/%3A/gi, ":")).join("/");

export interface S2Client {
  /** sel = an S2 paper selector: "ARXIV:1706.03762", "DOI:10.x/y" or a 40-hex paperId (selectorOf) */
  references(sel: string): Promise<unknown[]>;
  batch(ids: string[]): Promise<(Record<string, unknown> | null)[]>;
  paper(sel: string): Promise<Record<string, unknown>>;
  stats: S2Stats;
}

export function s2Client(policy: RetryPolicy = REQUEST_POLICY, fetchImpl: typeof fetch = fetch, interval: number = minIntervalMs()): S2Client {
  const stats: S2Stats = { calls: 0, ms: 0, retries: 0, trace: [] };
  const pacer: Pacer = { last: 0, interval };
  return {
    stats,
    async references(sel) {
      const out: unknown[] = [];
      let offset = 0;
      for (;;) {
        const url = `${BASE}/paper/${encodeSel(sel)}/references?fields=${REF_FIELDS}&limit=1000&offset=${offset}`;
        const page = await call<{ data?: unknown[]; next?: number }>(url, {}, policy, stats, fetchImpl, pacer);
        out.push(...(page.data ?? []));
        if (typeof page.next !== "number" || page.next <= offset) return out;
        offset = page.next;
      }
    },
    async batch(ids) {
      const out: (Record<string, unknown> | null)[] = [];
      for (let i = 0; i < ids.length; i += BATCH_MAX) {
        const chunk = ids.slice(i, i + BATCH_MAX);
        const res = await call<(Record<string, unknown> | null)[]>(`${BASE}/paper/batch?fields=${BATCH_FIELDS}`, { method: "POST", body: JSON.stringify({ ids: chunk }), headers: { "content-type": "application/json" } }, policy, stats, fetchImpl, pacer);
        out.push(...res);
      }
      return out;
    },
    async paper(sel) {
      return call<Record<string, unknown>>(`${BASE}/paper/${encodeSel(sel)}?fields=title,year,authors,externalIds,referenceCount,publicationDate,abstract`, {}, policy, stats, fetchImpl, pacer);
    },
  };
}
