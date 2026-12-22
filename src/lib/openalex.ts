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

const AUTHOR_CANDIDATES = 5;
const AUTHOR_WORK_CAP = 600; // 3 pages; prolific authors are marked truncated
const AUTHOR_FIELDS = "id,display_name,works_count,cited_by_count,orcid,last_known_institutions";
const AUTHOR_WORK_FIELDS = "id,ids,title,display_name,publication_year,publication_date,type,primary_location,locations,cited_by_count,authorships";

export interface OAAuthor {
  id: string;
  display_name?: string | null;
  works_count?: number | null;
  cited_by_count?: number | null;
  orcid?: string | null;
  last_known_institutions?: { display_name?: string | null }[] | null;
}

export class OpenAlexError extends Error {
  /** Calls made before the failure, so the caller can log them. */
  stats?: OAStats;
  constructor(public kind: "not_found" | "upstream" | "timeout", message: string) { super(message); }
}

export interface OAStats { calls: number; ms: number; trace: string[] }

export interface OAWork {
  id: string;
  ids?: { doi?: string | null } | null;
  title?: string | null;
  display_name?: string | null;
  publication_year?: number | null;
  cited_by_count?: number | null;
  authorships?: { author?: { id?: string | null; display_name?: string | null } | null; raw_author_name?: string | null }[] | null;
  referenced_works?: string[] | null;
  referenced_works_count?: number | null;
  locations?: { landing_page_url?: string | null }[] | null;
  publication_date?: string | null;
  type?: string | null;
  primary_location?: { landing_page_url?: string | null; source?: { display_name?: string | null } | null } | null;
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

const words = (name: string) => name.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\./g, " ").split(/\s+/).filter(Boolean);
/** "R. Gajbhiye", "J.-P. Serre", "V. K." — the first name is only an initial. */
export const isAbbreviated = (name: string) => words(name)[0]?.split("-").every((w) => w.length === 1) ?? false;

/**
 * MW.author.names (rule): Semantic Scholar shortens first names ("R. Gajbhiye"); OpenAlex keeps them as printed ("Rubal Gajbhiye").
 * A name is replaced only when the surname agrees, by position when both lists have the same length, else by a unique surname + initial.
 */
export function fullNames<A extends { name?: string | null }>(authors: A[], work: Pick<OAWork, "authorships">): A[] {
  const printed = (work.authorships ?? []).map((s) => {
    const raw = displayName(s.raw_author_name), shown = displayName(s.author?.display_name);
    return (raw && !isAbbreviated(raw) ? raw : (shown ?? raw ?? "")).replace(/\.(?=\p{L})/gu, ". ");
  });
  const last = (n: string) => words(n).at(-1);
  return authors.map((a, i) => {
    if (!a.name) return a;
    const mine = a.name;
    const hits = printed.length === authors.length
      ? (last(printed[i]) === last(mine) ? [printed[i]] : [])
      : printed.filter((p) => last(p) === last(mine) && words(p)[0]?.[0] === words(mine)[0]?.[0]);
    return hits.length === 1 && !isAbbreviated(hits[0]) ? { ...a, name: hits[0] } : a;
  });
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
    /** The paper's OpenAlex record, by DOI (arXiv papers: 10.48550/arXiv.{id}, new- and old-style ids). */
    work: (doi: string, fields = WORK_FIELDS) => get<OAWork>(`/works/doi:${doi.split("/").map(encodeURIComponent).join("/")}?select=${fields}`, "oa-work"),
    /** Title search (MW.ref.recover, OPP-2.3.E1). Best matches first, 5 results. */
    search: (q: string, fields: string) => get<{ results?: OAWork[] }>(`/works?filter=title.search:${encodeURIComponent(q.replace(/[,|:]/g, " "))}&per-page=5&select=${fields}`, "oa-title").then((r) => r.results ?? []),
    /** Author search by name (ADR 0004). Best matches first. */
    authors: (q: string) => get<{ results?: OAAuthor[] }>(`/authors?search=${encodeURIComponent(q)}&per-page=${AUTHOR_CANDIDATES}&select=${AUTHOR_FIELDS}`, "oa-authors").then((r) => r.results ?? []),
    author: (id: string) => get<OAAuthor>(`/authors/${encodeURIComponent(id)}?select=${AUTHOR_FIELDS}`, "oa-author"),
    /** All works of one author, newest first, cursor-paged 200 at a time up to `cap`. */
    async authorWorks(id: string, cap = AUTHOR_WORK_CAP): Promise<{ works: OAWork[]; truncated: boolean }> {
      const works: OAWork[] = [];
      let cursor: string | null = "*";
      while (cursor && works.length < cap) {
        const page: { results?: OAWork[]; meta?: { next_cursor?: string | null } } = await get(`/works?filter=author.id:${encodeURIComponent(id)}&sort=publication_date:desc&per-page=200&cursor=${encodeURIComponent(cursor)}&select=${AUTHOR_WORK_FIELDS}`, "oa-works");
        works.push(...(page.results ?? []));
        cursor = page.meta?.next_cursor ?? null;
      }
      return { works: works.slice(0, cap), truncated: !!cursor || works.length > cap };
    },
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

/** References for one paper from OpenAlex, by DOI. Returns null when OpenAlex also has none. */
export async function fetchOpenAlexReferences(doi: string, fetchImpl: typeof fetch = fetch) {
  const oa = oaClient(fetchImpl);
  try {
    const work = await oa.work(doi);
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
