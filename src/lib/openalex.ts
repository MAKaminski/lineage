import type { RawBundle, RawReference } from "./schema";

/**
 * MW.oa.fetch — OpenAlex fallback for references (ADR 0003, rung E3).
 *
 * Used only when Semantic Scholar returns 0 references for a paper it has indexed (it never parsed the
 * bibliography; e.g. 2609.00006 on 2026-12-02: S2 0 refs, OpenAlex 60). OpenAlex gives the reference list and
 * each reference's own references (so branches still form) but no citing sentences, intents or influence:
 * every reference comes back untyped, 1 point (D4).
 *
 * Calls: 1 for the paper + ceil(refs / 50) for the references. Free, keyless, CC0 data.
 */
const BASE = process.env.OPENALEX_BASE_URL ?? "https://api.openalex.org";
/**
 * Optional key (free: openalex.org/settings/api-key), sent as `api_key`. Needed in production: keyless
 * requests share one daily budget per client network, and Vercel's shared egress exhausts it
 * (preview 2026-12-02: 429 "Insufficient budget. Keyless requests from this client … share one free daily budget").
 */
export function withKey(url: string, key = process.env.OPENALEX_API_KEY): string {
  return key ? `${url}${url.includes("?") ? "&" : "?"}api_key=${encodeURIComponent(key)}` : url;
}
const PAGE = 50; // OpenAlex caps an OR filter at 50 ids per call
const TIMEOUT_MS = 8000;
const WORK_FIELDS = "id,ids,title,display_name,publication_year,referenced_works,referenced_works_count";
const REF_FIELDS = "id,ids,title,display_name,publication_year,cited_by_count,authorships,referenced_works,locations";

export class OpenAlexError extends Error {
  /** Calls made before the failure, so the caller can log them. */
  stats?: OAStats;
  constructor(public kind: "not_found" | "upstream" | "timeout", message: string) { super(message); }
}

export interface OAStats { calls: number; ms: number; trace: string[] }

interface OAWork {
  id: string;
  ids?: { doi?: string | null } | null;
  title?: string | null;
  display_name?: string | null;
  publication_year?: number | null;
  cited_by_count?: number | null;
  authorships?: { author?: { id?: string | null; display_name?: string | null } | null }[] | null;
  referenced_works?: string[] | null;
  referenced_works_count?: number | null;
  locations?: { landing_page_url?: string | null }[] | null;
}

/** "https://openalex.org/W123" → "W123". */
export const shortId = (url: string) => url.slice(url.lastIndexOf("/") + 1);

const ARXIV_DOI = /^(?:https?:\/\/doi\.org\/)?10\.48550\/arxiv\.(.+)$/i;
const ARXIV_URL = /arxiv\.org\/(?:abs|pdf)\/([^?#\s]+?)(?:v\d+)?(?:\.pdf)?$/i;

/** arXiv id of a work: from its arXiv DOI (10.48550/arXiv.X), else an arxiv.org landing page. Version suffix dropped. */
export function arxivIdOf(w: Pick<OAWork, "ids" | "locations">): string | null {
  const doi = w.ids?.doi?.match(ARXIV_DOI)?.[1];
  if (doi) return doi.replace(/v\d+$/, "");
  for (const l of w.locations ?? []) {
    const m = l.landing_page_url?.match(ARXIV_URL)?.[1];
    if (m) return m;
  }
  return null;
}

/** OpenAlex sometimes stores "Last, First"; show "First Last". One comma only, so "Smith, Jr." style suffixes are left alone. */
export function displayName(name: string | null | undefined): string | null {
  if (!name) return null;
  const parts = name.split(",").map((p) => p.trim());
  return parts.length === 2 && parts[0] && parts[1] && !/^(jr|sr|ii|iii|iv)\.?$/i.test(parts[1]) ? `${parts[1]} ${parts[0]}` : name.trim();
}

/** Rule step: OpenAlex works → the RawBundle reference shape the rest of the pipeline already consumes. */
export function toReferences(works: OAWork[]): { references: RawReference[]; refEdges: RawBundle["refEdges"] } {
  const references: RawReference[] = works.map((w) => {
    const arxiv = arxivIdOf(w);
    return {
      isInfluential: false, // OpenAlex has no influence flag
      intents: [], // …no citation intents → untyped
      contexts: [], // …and no citing sentences
      citedPaper: {
        paperId: shortId(w.id),
        externalIds: { OpenAlex: shortId(w.id), ...(arxiv ? { ArXiv: arxiv } : {}), ...(w.ids?.doi ? { DOI: w.ids.doi.replace(/^https?:\/\/doi\.org\//, "") } : {}) },
        title: w.title ?? w.display_name ?? null,
        year: w.publication_year ?? null,
        citationCount: w.cited_by_count ?? null,
        authors: (w.authorships ?? []).map((a) => ({ authorId: a.author?.id ? shortId(a.author.id) : null, name: displayName(a.author?.display_name) })),
      },
    };
  });
  const refEdges = works.map((w) => ({ id: shortId(w.id), refs: (w.referenced_works ?? []).map(shortId) }));
  return { references, refEdges };
}

export function oaClient(fetchImpl: typeof fetch = fetch) {
  const stats: OAStats = { calls: 0, ms: 0, trace: [] };
  async function get<T>(path: string, label: string): Promise<T> {
    const t0 = performance.now();
    stats.calls++;
    let res: Response;
    try {
      res = await fetchImpl(withKey(`${BASE}${path}`), { headers: { accept: "application/json" }, signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch (e) {
      stats.ms += performance.now() - t0;
      const timeout = e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError");
      stats.trace.push(`${label}:${timeout ? "timeout" : "error"}`);
      throw new OpenAlexError(timeout ? "timeout" : "upstream", `OpenAlex ${timeout ? "timed out" : "unreachable"}: ${String(e)}`);
    }
    const dt = Math.round(performance.now() - t0);
    stats.ms += dt;
    stats.trace.push(`${label}:${res.status}:${dt}ms`);
    if (res.status === 404) throw new OpenAlexError("not_found", "OpenAlex has no record of this paper.");
    if (!res.ok) throw new OpenAlexError("upstream", `OpenAlex returned ${res.status}: ${(await res.text()).slice(0, 160)}`);
    return (await res.json()) as T;
  }
  return {
    stats,
    /** The paper's OpenAlex record, by its arXiv DOI (works for new- and old-style ids). */
    work: (arxivId: string) => get<OAWork>(`/works/doi:10.48550/arXiv.${encodeURIComponent(arxivId)}?select=${WORK_FIELDS}`, "oa-work"),
    /** Referenced works in pages of 50, order preserved. Ids OpenAlex no longer resolves are dropped. */
    async works(ids: string[]): Promise<OAWork[]> {
      const byId = new Map<string, OAWork>();
      for (let i = 0; i < ids.length; i += PAGE) {
        const chunk = ids.slice(i, i + PAGE);
        const page = await get<{ results?: OAWork[] }>(`/works?filter=openalex_id:${chunk.join("|")}&per-page=${PAGE}&select=${REF_FIELDS}`, "oa-refs");
        for (const w of page.results ?? []) byId.set(shortId(w.id), w);
      }
      return ids.map((id) => byId.get(id)).filter((w): w is OAWork => !!w);
    },
  };
}

/** References for one paper from OpenAlex. Returns null when OpenAlex also has none. */
export async function fetchOpenAlexReferences(arxivId: string, fetchImpl: typeof fetch = fetch) {
  const oa = oaClient(fetchImpl);
  try {
    const work = await oa.work(arxivId);
    const ids = (work.referenced_works ?? []).map(shortId);
    if (!ids.length) return { refs: null, listed: work.referenced_works_count ?? 0, stats: oa.stats };
    const works = await oa.works(ids);
    return { refs: toReferences(works), listed: work.referenced_works_count ?? ids.length, stats: oa.stats };
  } catch (e) {
    const err = e instanceof OpenAlexError ? e : new OpenAlexError("upstream", `OpenAlex response unreadable: ${String(e)}`);
    err.stats = oa.stats;
    throw err;
  }
}
