import { arxivIdOf, displayName, oaClient, OpenAlexError, shortId, type OAAuthor, type OAWork } from "./openalex";
import { AuthorCandidate, AuthorTimeline, type AuthorWork, type WorkType } from "./schema";

/**
 * Author timeline (ADR 0004). A person's works over time, from OpenAlex.
 *   MW.author.search   name → up to 5 candidates (names are ambiguous; ORCID + institution help pick)
 *   MW.author.timeline OpenAlex author id → AuthorTimeline (Tier 0 rules, no model)
 * Every arXiv-linked work opens its own lineage graph at /abs/[id].
 */

/** OpenAlex work types → the six chips the timeline shows. */
export function workTypeOf(t: string | null | undefined, venue: string | null): WorkType {
  switch (t) {
    case "article": case "review": case "letter": return /arxiv|ssrn|biorxiv|medrxiv|research square/i.test(venue ?? "") ? "preprint" : "article";
    case "preprint": case "posted-content": return "preprint";
    case "dissertation": return "thesis";
    case "book": case "book-chapter": case "monograph": return "book";
    case "proceedings-article": case "conference-paper": return "conference";
    default: return "other";
  }
}

const AUTHOR_ID = /^A\d+$/;
export const isAuthorId = (s: string) => AUTHOR_ID.test(s);

export function toCandidate(a: OAAuthor): AuthorCandidate {
  return AuthorCandidate.parse({
    id: shortId(a.id),
    name: displayName(a.display_name) ?? "(unnamed author)",
    works: a.works_count ?? 0,
    citedBy: a.cited_by_count ?? 0,
    orcid: a.orcid ? a.orcid.replace(/^https?:\/\/orcid\.org\//, "") : null,
    institution: a.last_known_institutions?.[0]?.display_name ?? null,
  });
}

/** Rule step: one OpenAlex work → one timeline row, seen from author `authorId`. */
export function toWork(w: OAWork, authorId: string): AuthorWork {
  const venue = w.primary_location?.source?.display_name ?? null;
  const ships = w.authorships ?? [];
  const idx = ships.findIndex((s) => s.author?.id && shortId(s.author.id) === authorId);
  const doi = w.ids?.doi ? w.ids.doi.replace(/^https?:\/\/doi\.org\//, "") : null;
  return {
    id: shortId(w.id),
    title: (w.title ?? w.display_name ?? "(untitled)").trim(),
    year: w.publication_year ?? null,
    date: w.publication_date ?? null,
    type: workTypeOf(w.type, venue),
    venue,
    arxivId: arxivIdOf(w),
    doi,
    url: w.primary_location?.landing_page_url ?? (doi ? `https://doi.org/${doi}` : null),
    citedBy: w.cited_by_count ?? 0,
    authorCount: ships.length,
    position: idx >= 0 ? idx + 1 : null,
    coauthors: ships.filter((_, i) => i !== idx).map((s) => displayName(s.author?.display_name)).filter((n): n is string => !!n).slice(0, 3),
  };
}

/** Rule step: author + works → AuthorTimeline (newest first, per-year counts by type, totals). */
export function buildTimeline(author: OAAuthor, raw: OAWork[], opts: { truncated: boolean; calls: number }): AuthorTimeline {
  const id = shortId(author.id);
  const works = raw.map((w) => toWork(w, id)).sort((a, b) => (b.date ?? `${b.year ?? 0}`).localeCompare(a.date ?? `${a.year ?? 0}`));
  const byYear = new Map<number, Record<WorkType, number>>();
  for (const w of works) {
    if (w.year === null) continue;
    const row = byYear.get(w.year) ?? { article: 0, preprint: 0, conference: 0, thesis: 0, book: 0, other: 0 };
    row[w.type]++;
    byYear.set(w.year, row);
  }
  const years = [...byYear.entries()].sort((a, b) => a[0] - b[0]).map(([year, byType]) => ({ year, count: Object.values(byType).reduce((s, n) => s + n, 0), byType }));
  const coauthors = new Set(raw.flatMap((w) => (w.authorships ?? []).map((s) => s.author?.id).filter((x): x is string => !!x && shortId(x) !== id)));
  return AuthorTimeline.parse({
    author: toCandidate(author),
    works,
    years,
    stats: {
      works: works.length,
      onArxiv: works.filter((w) => w.arxivId).length,
      citedBy: works.reduce((s, w) => s + w.citedBy, 0),
      firstYear: years[0]?.year ?? null,
      lastYear: years.at(-1)?.year ?? null,
      coauthors: coauthors.size,
    },
    meta: { schemaVersion: 1, source: "openalex", truncated: opts.truncated, calls: opts.calls },
  });
}

export async function searchAuthors(q: string, fetchImpl: typeof fetch = fetch) {
  const oa = oaClient(fetchImpl);
  const rows = await oa.authors(q);
  return { candidates: rows.map(toCandidate), stats: oa.stats };
}

export async function fetchTimeline(id: string, fetchImpl: typeof fetch = fetch) {
  const oa = oaClient(fetchImpl);
  const [author, { works, truncated }] = await Promise.all([oa.author(id), oa.authorWorks(id)]);
  return { timeline: buildTimeline(author, works, { truncated, calls: oa.stats.calls }), stats: oa.stats };
}

export { OpenAlexError };
