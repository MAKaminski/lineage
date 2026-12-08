import { get, put } from "@vercel/blob";
import { parsePaper, pathOfKey } from "./parse";
import { parseRepo } from "./repo";
import { Highlights, type HighlightItem, type HighlightKind, type SearchItem, type SearchesStatus } from "./schema";
import { isRow, type Row } from "./posthog-query";
import { isSearchRow, type SearchRow } from "./search-console";
import { SITE } from "./site";
import { seedIndex } from "@/data/seeds";

/**
 * MW.highlights.rank + BE.highlights.store + MW.highlights.read (ADR 0013).
 * Tier 0 rules only: no model anywhere. The cron ranks once a day and stores the result;
 * the page, API, CLI and MCP tool all read that one payload.
 */

export const MIN_PEOPLE = 2;
export const TOP_N = 5;
const AUTHOR_ID = /^A\d{4,12}$/;

export type Rows = Record<HighlightKind, Row[]>;

const seedTitle = new Map(seedIndex.map((s) => [s.arxivId, s.title]));
const clean = (s: string | null | undefined, max = 140) => (s ?? "").replace(/[\u0000-\u001f<>]/g, "").replace(/\s+/g, " ").trim().slice(0, max);

/** H5: re-validate a client-sent key; null = drop the row. */
export function resolveKey(kind: HighlightKind, rawKey: string, rawLabel: string | null): { key: string; label: string; href: string } | null {
  if (kind === "paper") {
    const p = parsePaper(rawKey);
    if (!p.ok) return null;
    return { key: p.key, label: clean(rawLabel) || seedTitle.get(p.key) || p.key, href: pathOfKey(p.key) };
  }
  if (kind === "author") {
    const id = rawKey.trim().toUpperCase();
    if (!AUTHOR_ID.test(id)) return null;
    return { key: id, label: clean(rawLabel, 80) || id, href: `/author/${id}` };
  }
  const r = parseRepo(rawKey);
  if (!r) return null;
  const full = `${r.owner}/${r.name}`;
  return { key: full, label: full, href: `/repo/${full}` };
}

/** H3: score = people + max(0, people − prevPeople); floor MIN_PEOPLE; ties → views, then key. */
export function rank(kind: HighlightKind, rows: Row[]): HighlightItem[] {
  const byKey = new Map<string, HighlightItem>();
  for (const r of rows.filter(isRow)) {
    const [rawKey, rawLabel, people, prevPeople, views] = r;
    if (people < MIN_PEOPLE) continue;
    const k = resolveKey(kind, rawKey, rawLabel);
    if (!k) continue;
    const prev = byKey.get(k.key); // two raw keys can normalize to one (e.g. 1706.03762v5): keep the bigger row
    if (prev && prev.people >= people) continue;
    byKey.set(k.key, { kind, ...k, people, prevPeople, views, score: people + Math.max(0, people - prevPeople), isNew: prevPeople === 0 });
  }
  return [...byKey.values()].sort((a, b) => b.score - a.score || b.views - a.views || a.key.localeCompare(b.key)).slice(0, TOP_N);
}

// ---- Search Console queries (ADR 0014) ----
export const MIN_CLICKS = 3;
const QUERY_OK = /^[a-z0-9 .:/'+&-]+$/;

/** S5: normalise a search query, or null = drop it (never trimmed into something else). */
export function normalizeQuery(raw: string): string | null {
  const q = raw.toLowerCase().replace(/\s+/g, " ").trim();
  if (!q || q.length > 80) return null;
  if (!QUERY_OK.test(q) || q.includes("@") || /\d{7,}/.test(q)) return null;
  return q;
}

/** What the cron hands to build(): the Search Console status plus this week's and last week's rows. */
export interface SearchInput { status: Exclude<SearchesStatus, "empty">; cur: SearchRow[]; prev: SearchRow[] }
export const searchesOff: SearchInput = { status: "off", cur: [], prev: [] };

/** S5 + S6: clicks ≥ MIN_CLICKS; score = clicks + max(0, clicks − prevClicks); ties → impressions, then query; top N. */
export function rankSearches(cur: SearchRow[], prev: SearchRow[]): SearchItem[] {
  const prevClicks = new Map<string, number>();
  for (const r of prev.filter(isSearchRow)) {
    const q = normalizeQuery(r[0]);
    if (q) prevClicks.set(q, (prevClicks.get(q) ?? 0) + r[1]);
  }
  const byQ = new Map<string, SearchItem>();
  for (const [raw, clicks, impressions, position] of cur.filter(isSearchRow)) {
    const query = normalizeQuery(raw);
    if (!query) continue;
    const had = byQ.get(query); // "Arxiv  Graph" and "arxiv graph" are one query
    const c = clicks + (had?.clicks ?? 0), imp = impressions + (had?.impressions ?? 0);
    const pc = prevClicks.get(query) ?? 0;
    byQ.set(query, { query, clicks: c, prevClicks: pc, impressions: imp, position: Math.round((had ? Math.min(had.position, position) : position) * 10) / 10, score: c + Math.max(0, c - pc), isNew: pc === 0 });
  }
  return [...byQ.values()].filter((i) => i.clicks >= MIN_CLICKS).sort((a, b) => b.score - a.score || b.impressions - a.impressions || a.query.localeCompare(b.query)).slice(0, TOP_N);
}

const arrow = (isNew: boolean, now: number, before: number) => (isNew ? "new" : now > before ? `↑${now - before}` : now < before ? `↓${before - now}` : "=");
const delta = (i: HighlightItem) => arrow(i.isNew, i.people, i.prevPeople);

export function postText(h: Pick<Highlights, "papers" | "authors" | "repos"> & { searches?: SearchItem[] }): { post: string; postShort: string } {
  const searches = h.searches ?? [];
  const host = SITE.url.replace(/\/$/, "");
  const section = (title: string, items: HighlightItem[]) =>
    items.length ? [title, ...items.map((i, n) => `${n + 1}. ${i.label} (${i.people} people, ${delta(i)}) ${host}${i.href}`)] : [];
  const lines = [
    "Trending on Lineage this week: what people looked up",
    ...section("Papers", h.papers),
    ...section("Authors", h.authors),
    ...section("Repos", h.repos),
    ...(searches.length ? ["Searches that found Lineage", ...searches.map((s, n) => `${n + 1}. "${s.query}" (${s.clicks} clicks, ${arrow(s.isNew, s.clicks, s.prevClicks)})`)] : []),
    "",
    `Counts are approximate (distinct browsers, 7 days${searches.length ? "; searches are Google clicks, 7 days ending 3 days ago" : ""}). ${host}/#trending`,
  ];
  const post = h.papers.length || h.authors.length || h.repos.length || searches.length ? lines.join("\n") : "";
  let postShort = "";
  if (h.papers.length) {
    const tail = ` ${host}/#trending`;
    const head = "Most looked-up papers on Lineage this week: ";
    const names: string[] = [];
    for (const p of h.papers.slice(0, 3)) {
      const next = [...names, `${p.label.length > 60 ? p.label.slice(0, 59) + "…" : p.label}`];
      if ((head + next.join(" · ") + tail).length > 280) break;
      names.splice(0, names.length, ...next);
    }
    postShort = names.length ? head + names.join(" · ") + tail : "";
  }
  return { post, postShort };
}

export function build(rows: Rows, source: Highlights["source"], generatedAt: string, search: SearchInput = searchesOff): Highlights {
  const papers = rank("paper", rows.paper), authors = rank("author", rows.author), repos = rank("repo", rows.repo);
  const searches = search.status === "ok" ? rankSearches(search.cur, search.prev) : [];
  const searchesStatus: SearchesStatus = search.status === "ok" ? (searches.length ? "ok" : "empty") : search.status;
  const any = papers.length + authors.length + repos.length + searches.length > 0;
  return Highlights.parse({
    version: 1, status: any ? "ok" : "empty", source, generatedAt, windowDays: 7, papers, authors, repos, searches, searchesStatus,
    ...postText({ papers, authors, repos, searches }),
    note: any ? "Ranked from lookups that resolved to a paper, author or repo; counts are distinct browsers over 7 days and approximate." : `Nothing reached ${MIN_PEOPLE} people this week yet.`,
  });
}

export function emptyHighlights(status: "off" | "unavailable", note: string, source: Highlights["source"] = "none"): Highlights {
  return { version: 1, status, source, generatedAt: null, windowDays: 7, papers: [], authors: [], repos: [], searches: [], searchesStatus: "off", post: "", postShort: "", note };
}

// ---- BE.highlights.store: one private Blob object, overwritten daily ----
export const HIGHLIGHTS_KEY = "highlights/v1.json";

export interface HighlightsStore {
  readonly name: "blob" | "memory" | "off";
  get(): Promise<Highlights | null>;
  put(h: Highlights): Promise<void>;
}

export const blobHighlights: HighlightsStore = {
  name: "blob",
  async get() {
    const res = await get(HIGHLIGHTS_KEY, { access: "private" });
    if (!res || res.statusCode !== 200) return null;
    const r = Highlights.safeParse(JSON.parse(await new Response(res.stream).text()));
    return r.success ? r.data : null;
  },
  async put(h) {
    await put(HIGHLIGHTS_KEY, JSON.stringify(h), { access: "private", contentType: "application/json", addRandomSuffix: false, allowOverwrite: true });
  },
};

export function memoryHighlights(initial: Highlights | null = null): HighlightsStore & { value: Highlights | null } {
  const s = { name: "memory" as const, value: initial, get: async () => s.value, put: async (h: Highlights) => void (s.value = h) };
  return s;
}

export const offHighlights: HighlightsStore = { name: "off", get: async () => null, put: async () => {} };

/** H8: blob when a store is connected; otherwise off. Fixture mode is handled by readHighlights, not here. */
export function defaultHighlightsStore(env: Record<string, string | undefined> = process.env): HighlightsStore {
  return env.BLOB_READ_WRITE_TOKEN || env.BLOB_STORE_ID ? blobHighlights : offHighlights;
}

let active: HighlightsStore | null = null;
export const getHighlightsStore = () => (active ??= defaultHighlightsStore());
export const setHighlightsStore = (s: HighlightsStore | null) => void (active = s);

/** MW.highlights.read: what the page, API, CLI and MCP tool serve. Never throws. */
export async function readHighlights(env: Record<string, string | undefined> = process.env, store: HighlightsStore = getHighlightsStore()): Promise<Highlights> {
  if (env.HIGHLIGHTS_SOURCE === "fixture") {
    const f = (await import("../../fixtures/highlights/rows.json")).default as unknown as { papers: Row[]; authors: Row[]; repos: Row[]; searches: { cur: SearchRow[]; prev: SearchRow[] } };
    return build({ paper: f.papers, author: f.authors, repo: f.repos }, "fixture", "2026-12-08T06:00:00.000Z", { status: "ok", ...f.searches });
  }
  if (store.name === "off") return emptyHighlights("off", "Trending fills in once the daily job has run.");
  try {
    return (await store.get()) ?? emptyHighlights("off", "Trending fills in once the daily job has run.", "blob");
  } catch (e) {
    console.error(JSON.stringify({ event: "highlights_read_error", error: String(e) }));
    return emptyHighlights("unavailable", "Trending is unavailable right now.", "blob");
  }
}
