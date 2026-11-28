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

export interface S2Stats { calls: number; ms: number; retries: number }

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function s2Headers(): Record<string, string> {
  const h: Record<string, string> = { accept: "application/json" };
  const key = process.env.S2_API_KEY;
  if (key) h["x-api-key"] = key;
  return h;
}

async function call<T>(url: string, init: RequestInit, policy: RetryPolicy, stats: S2Stats, fetchImpl: typeof fetch): Promise<T> {
  let lastRetryAfter: number | undefined;
  for (let attempt = 0; ; attempt++) {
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
    stats.ms += performance.now() - t0;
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

export interface S2Client {
  references(arxivId: string): Promise<unknown[]>;
  batch(ids: string[]): Promise<(Record<string, unknown> | null)[]>;
  paper(arxivId: string): Promise<Record<string, unknown>>;
  stats: S2Stats;
}

export function s2Client(policy: RetryPolicy = REQUEST_POLICY, fetchImpl: typeof fetch = fetch): S2Client {
  const stats: S2Stats = { calls: 0, ms: 0, retries: 0 };
  return {
    stats,
    async references(arxivId) {
      const out: unknown[] = [];
      let offset = 0;
      for (;;) {
        const url = `${BASE}/paper/ARXIV:${encodeURIComponent(arxivId)}/references?fields=${REF_FIELDS}&limit=1000&offset=${offset}`;
        const page = await call<{ data?: unknown[]; next?: number }>(url, {}, policy, stats, fetchImpl);
        out.push(...(page.data ?? []));
        if (typeof page.next !== "number" || page.next <= offset) return out;
        offset = page.next;
      }
    },
    async batch(ids) {
      const out: (Record<string, unknown> | null)[] = [];
      for (let i = 0; i < ids.length; i += BATCH_MAX) {
        const chunk = ids.slice(i, i + BATCH_MAX);
        const res = await call<(Record<string, unknown> | null)[]>(`${BASE}/paper/batch?fields=${BATCH_FIELDS}`, { method: "POST", body: JSON.stringify({ ids: chunk }), headers: { "content-type": "application/json" } }, policy, stats, fetchImpl);
        out.push(...res);
      }
      return out;
    },
    async paper(arxivId) {
      return call<Record<string, unknown>>(`${BASE}/paper/ARXIV:${encodeURIComponent(arxivId)}?fields=title,year,authors,externalIds,referenceCount,publicationDate`, {}, policy, stats, fetchImpl);
    },
  };
}
