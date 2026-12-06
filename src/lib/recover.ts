import { classifyRef } from "./classify";
import { oaClient, toReferences, type OAStats, type OAWork } from "./openalex";
import type { RawBundle, RawReference } from "./schema";

/**
 * MW.ref.recover (issue #10, OPP-2.3.E1): Tier 0 rules, no model.
 *
 * Semantic Scholar leaves some real works detached: no paperId, no authors (HF Transformers 2020, Memorizing
 * Transformers). For each detached row that MW.ref.classify keeps as a citation:
 *   1. duplicate (0 calls): its normalised title equals, or ends with, a resolved reference's normalised title
 *      (author names garbled into the front: "Le, Ilya Sutskever… Multitask sequence to sequence learning").
 *      → resolution "duplicate", folded with the skipped lines, 0 points.
 *   2. title match (1 OpenAlex call; a 2nd only when the title has a possible line-break hyphen): `title.search`, then accept ONLY an exact normalised title match with
 *      |Δyear| ≤ 1. A row with no year needs exactly one exact match. → resolution "title-match"; the row takes the
 *      OpenAlex work's id, authors, year and DOI and keeps its own citing sentences, intents and influence.
 * Anything else stays detached. Runs on the first scrape only (the result is stored in the bundle), at most
 * MAX_SEARCHES calls in parallel, 8 s timeout each. Never fails the request: an OpenAlex error leaves the row detached.
 */
export const MAX_SEARCHES = 10;
const MIN_TITLE = 12; // normalised chars; shorter titles ("DeepMind") never match by title
const MIN_DUP = 20; // a resolved title must be this long to count as the tail of a garbled row
const SEARCH_FIELDS = "id,ids,title,display_name,publication_year,cited_by_count,authorships,referenced_works,locations";

/** Lowercase, accents stripped, letters and digits only: "Memorizing trans-formers" → "memorizingtransformers". */
export function normTitle(t: string | null | undefined): string {
  return (t ?? "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/[łŀ]/g, "l").replace(/ø/g, "o").replace(/ß/g, "ss").replace(/æ/g, "ae").replace(/œ/g, "oe").replace(/[đð]/g, "d").replace(/þ/g, "th").replace(/ı/g, "i")
    .replace(/[^a-z0-9]/g, "");
}

const clean = (t: string) => t.replace(/[^\p{L}\p{N}\s-]/gu, " ").replace(/\s+/g, " ").trim();
/** A token with exactly one hyphen between lowercase letters may be a PDF line break ("trans-formers"); "State-of-the-Art" is not. */
const BROKEN = /(?<![\p{L}-])(\p{L}*\p{Ll})-(\p{Ll}\p{L}*)(?![\p{L}-])/gu;

/** Search texts, in order: the title as written; then, only if it has a possible line-break hyphen, with those joined. */
export function searchQueries(t: string): string[] {
  const first = clean(t);
  const joined = clean(t.replace(BROKEN, "$1$2"));
  return joined !== first ? [first, joined] : [first];
}

/** Rule step: the one OpenAlex work a row may take, or null. */
export function matchWork(row: { title: string; year: number | null }, results: OAWork[]): OAWork | null {
  const n = normTitle(row.title);
  if (n.length < MIN_TITLE || row.title.trim().split(/\s+/).length < 2) return null;
  const exact = results.filter((w) => normTitle(w.title ?? w.display_name) === n);
  if (row.year === null) return exact.length === 1 ? exact[0] : null;
  const near = exact.filter((w) => typeof w.publication_year === "number" && Math.abs(w.publication_year - row.year!) <= 1);
  near.sort((a, b) => (b.cited_by_count ?? 0) - (a.cited_by_count ?? 0));
  return near[0] ?? null;
}

/** Rule step: the resolved reference a garbled row repeats, or null. */
export function duplicateOf(title: string, resolved: { id: string; norm: string }[]): string | null {
  const n = normTitle(title);
  return resolved.find((r) => r.norm.length >= MIN_DUP && (n === r.norm || n.endsWith(r.norm)))?.id ?? null;
}

export interface RecoverStats extends OAStats { recovered: number; duplicates: number; misses: number; errors: number }

/** Candidates: detached, kept as a citation by MW.ref.classify, not already handled. */
function candidates(refs: RawReference[]): number[] {
  return refs.flatMap((r, i) => {
    const p = r.citedPaper;
    if (p?.paperId || r.resolution || !p?.title) return [];
    return classifyRef(p.title, { resolved: false, authorCount: (p.authors ?? []).length }) === "citation" ? [i] : [];
  });
}

export async function recoverReferences(raw: RawBundle, fetchImpl: typeof fetch = fetch): Promise<{ raw: RawBundle; stats: RecoverStats | null }> {
  if (raw.refSource === "openalex") return { raw, stats: null }; // OpenAlex rows are all resolved already
  const idx = candidates(raw.references);
  if (!idx.length) return { raw, stats: null };

  const resolved = raw.references.flatMap((r) => (r.citedPaper?.paperId ? [{ id: r.citedPaper.paperId, norm: normTitle(r.citedPaper.title) }] : []));
  const refs = [...raw.references];
  const oa = oaClient(fetchImpl);
  const stats: RecoverStats = { ...oa.stats, recovered: 0, duplicates: 0, misses: 0, errors: 0 };

  const search: number[] = [];
  for (const i of idx) {
    const dup = duplicateOf(refs[i].citedPaper!.title!, resolved);
    if (dup) { refs[i] = { ...refs[i], resolution: "duplicate", duplicateOf: dup }; stats.duplicates++; }
    else search.push(i);
  }

  const seen = new Set(resolved.map((r) => r.id));
  const results = await Promise.allSettled(search.slice(0, MAX_SEARCHES).map(async (i) => {
    const p = refs[i].citedPaper!;
    const row = { title: p.title!, year: typeof p.year === "number" ? p.year : null };
    for (const q of searchQueries(p.title!)) {
      const w = matchWork(row, await oa.search(q, SEARCH_FIELDS));
      if (w) return { i, w };
    }
    return { i, w: null };
  }));
  for (const r of results) {
    if (r.status === "rejected") { stats.errors++; continue; }
    const { i, w } = r.value;
    if (!w || seen.has(w.id.slice(w.id.lastIndexOf("/") + 1))) { stats.misses++; continue; }
    const [mapped] = toReferences([w]).references;
    seen.add(mapped.citedPaper!.paperId!);
    refs[i] = { ...refs[i], citedPaper: mapped.citedPaper, resolution: "title-match" };
    stats.recovered++;
  }
  stats.misses += Math.max(0, search.length - MAX_SEARCHES);
  Object.assign(stats, { calls: oa.stats.calls, ms: oa.stats.ms, trace: oa.stats.trace });
  return { raw: { ...raw, references: refs }, stats };
}

