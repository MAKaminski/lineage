/**
 * MW.s2.freshness (ADR 0015): how long a Semantic Scholar answer is trusted before we ask again.
 * Every S2 answer is kept in Blob (BE.bundle.store, BE.s2.memo). A view inside its window makes 0 S2 calls.
 *
 *   complete bundle  90 d  Michael, 2026-12-21: "call it 90 days"
 *   DOI → paper id   90 d  an id mapping does not change
 *   zero references   1 d  S2 indexed the paper but hasn't parsed its bibliography yet; fills in within days
 *   lanes (throttled) 1 h  the batch call was refused; a retry normally succeeds within the hour
 *   not found         1 d  new papers (e.g. 2612.30145) appear in S2 within days, not months
 */
const H = 3_600_000;
export const TTL_MS = { complete: 90 * 24 * H, doi: 90 * 24 * H, empty: 24 * H, lanes: H, miss: 24 * H } as const;
export type FreshClass = keyof typeof TTL_MS;

export const isFresh = (fetchedAt: string | undefined, cls: FreshClass, now = Date.now()) =>
  !!fetchedAt && now - Date.parse(fetchedAt) < TTL_MS[cls];

/** A stored bundle's class: incomplete answers are re-asked sooner. */
export const bundleClass = (b: { references: unknown[]; refEdges: unknown[] | null }): FreshClass =>
  b.references.length === 0 ? "empty" : b.refEdges === null ? "lanes" : "complete";
