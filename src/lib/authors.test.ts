import { afterEach, describe, expect, it, vi } from "vitest";
import { buildTimeline, fetchTimeline, isAuthorId, searchAuthors, toCandidate, toWork, workTypeOf } from "./authors";
import { looksLikeFullName, looksLikeName } from "./parse";
import { AuthorTimeline } from "./schema";
import { shownDate } from "@/components/AuthorView";
import { GET as searchGET } from "@/app/api/author/search/route";
import { GET as timelineGET } from "@/app/api/author/[id]/route";

/** Synthetic OpenAlex-shaped records (no real OpenAlex content). */
const AUTHOR = { id: "https://openalex.org/A1", display_name: "Doe, Jane", works_count: 4, cited_by_count: 30, orcid: "https://orcid.org/0000-0000-0000-0001", last_known_institutions: [{ display_name: "Example University" }] };
const me = { author: { id: "https://openalex.org/A1", display_name: "Jane Doe" } };
const co = (n: number) => ({ author: { id: `https://openalex.org/A${100 + n}`, display_name: `Co Author ${n}` } });
const W = (n: number, extra: Record<string, unknown>) => ({ id: `https://openalex.org/W${n}`, ids: {}, title: `Work ${n}`, publication_year: 2015 + n, publication_date: `${2015 + n}-03-01`, cited_by_count: n, authorships: [me], primary_location: { source: { display_name: "Journal X" }, landing_page_url: `https://example.org/w${n}` }, ...extra });
const WORKS = [
  W(1, { type: "dissertation", primary_location: { source: { display_name: "University Repository" } } }),
  W(2, { type: "article", authorships: [co(1), me, co(2), co(3), co(4)] }),
  W(3, { type: "preprint", ids: { doi: "https://doi.org/10.48550/arxiv.2101.00003" }, primary_location: { source: { display_name: "arXiv" } } }),
  W(4, { type: "article", locations: [{ landing_page_url: "https://arxiv.org/abs/2202.00004v2" }] }),
];
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

afterEach(() => vi.unstubAllGlobals());

describe("FE.url.parse author branch", () => {
  it.each(["Guillermo Navas-Palencia", "Yejin Choi", "José Hernández-Orallo", "Le Bras"])("%s reads as a name", (s) => expect(looksLikeName(s)).toBe(true));
  it.each(["2605.15156", "arxiv.org/abs/2605.15156", "ab", "26O5.15156", "https://example.org"])("%s does not", (s) => expect(looksLikeName(s)).toBe(false));
  it("⌘K needs two words, so single-word commands (blame, theme, stakes) never become author searches", () => {
    for (const cmd of ["blame", "theme", "stakes", "replay"]) expect(looksLikeFullName(cmd)).toBe(false);
    expect(looksLikeFullName("Yejin Choi")).toBe(true);
  });
});

describe("MW.author.timeline rule steps", () => {
  it("year-only works (OpenAlex YYYY-01-01) show the year", () => {
    expect(shownDate({ date: "2024-01-01", year: 2024 })).toBe("2024");
    expect(shownDate({ date: "2025-08-12", year: 2025 })).toBe("2025-08-12");
    expect(shownDate({ date: null, year: null })).toBe("—");
  });

  it("author ids are OpenAlex A-ids", () => {
    expect(isAuthorId("A5070608999")).toBe(true);
    expect(isAuthorId("W123")).toBe(false);
  });

  it("maps OpenAlex types to the six chips; SSRN/arXiv journal-typed works count as preprints", () => {
    expect(workTypeOf("article", "Numerical Algorithms")).toBe("article");
    expect(workTypeOf("article", "SSRN Electronic Journal")).toBe("preprint");
    expect(workTypeOf("dissertation", null)).toBe("thesis");
    expect(workTypeOf("proceedings-article", null)).toBe("conference");
    expect(workTypeOf("dataset", null)).toBe("other");
  });

  it("candidate: flips 'Last, First', strips the ORCID URL", () => {
    expect(toCandidate(AUTHOR)).toEqual({ id: "A1", name: "Jane Doe", works: 4, citedBy: 30, orcid: "0000-0000-0000-0001", institution: "Example University" });
  });

  it("work row: author position, up to 3 co-authors, arXiv id from DOI or a secondary location", () => {
    const w2 = toWork(WORKS[1], "A1");
    expect(w2).toMatchObject({ position: 2, authorCount: 5, coauthors: ["Co Author 1", "Co Author 2", "Co Author 3"], type: "article" });
    expect(toWork(WORKS[2], "A1").arxivId).toBe("2101.00003");
    expect(toWork(WORKS[3], "A1").arxivId).toBe("2202.00004");
  });

  it("timeline: newest first, per-year counts by type, totals tie", () => {
    const t = AuthorTimeline.parse(buildTimeline(AUTHOR, WORKS, { truncated: false, calls: 2 }));
    expect(t.works.map((w) => w.id)).toEqual(["W4", "W3", "W2", "W1"]);
    expect(t.years.map((y) => y.year)).toEqual([2016, 2017, 2018, 2019]);
    expect(t.years.reduce((s, y) => s + y.count, 0)).toBe(t.stats.works);
    expect(t.stats).toEqual({ works: 4, onArxiv: 2, citedBy: 10, firstYear: 2016, lastYear: 2019, coauthors: 4 });
  });
});

/** OpenAlex stub: author search, author record, works (2 cursor pages). */
function oaStub() {
  const urls: string[] = [];
  const f = vi.fn(async (u: string | URL | Request) => {
    const url = String(u);
    urls.push(url);
    if (url.includes("/authors?search=")) return json({ results: [AUTHOR] });
    if (url.includes("/authors/A1")) return json(AUTHOR);
    if (url.includes("/authors/A404")) return json({}, 404);
    if (url.includes("cursor=*") || url.includes("cursor=%2A")) return json({ results: WORKS.slice(0, 2), meta: { next_cursor: "c2" } });
    if (url.includes("cursor=c2")) return json({ results: WORKS.slice(2), meta: { next_cursor: null } });
    return json({}, 500);
  });
  return { f: f as unknown as typeof fetch, urls };
}

describe("MW.author.search / MW.author.timeline", () => {
  it("search returns candidates from one call", async () => {
    const { f, urls } = oaStub();
    const r = await searchAuthors("Jane Doe", f);
    expect(r.candidates).toHaveLength(1);
    expect(urls).toHaveLength(1);
  });

  it("timeline follows the works cursor and builds from all pages", async () => {
    const { f, urls } = oaStub();
    const { timeline } = await fetchTimeline("A1", f);
    expect(timeline.stats.works).toBe(4);
    expect(timeline.meta).toMatchObject({ truncated: false, calls: 3 });
    expect(urls.filter((u) => u.includes("/works?"))).toHaveLength(2);
  });

  it("GET /api/author/search: 200 cached a day; too-short name → 400", async () => {
    vi.stubGlobal("fetch", oaStub().f);
    const ok = await searchGET(new Request("http://x/api/author/search?q=Jane%20Doe"));
    expect(ok.status).toBe(200);
    expect(ok.headers.get("cache-control")).toBe("public, s-maxage=86400, stale-while-revalidate=604800");
    expect((await searchGET(new Request("http://x/api/author/search?q=ab"))).status).toBe(400);
  });

  it("GET /api/author/[id]: 200 valid timeline; bad id 400; unknown id 404; OpenAlex down 503 no-store", async () => {
    vi.stubGlobal("fetch", oaStub().f);
    const call = (id: string) => timelineGET(new Request(`http://x/api/author/${id}`), { params: Promise.resolve({ id }) });
    const ok = await call("a1");
    expect(ok.status).toBe(200);
    expect(AuthorTimeline.safeParse(await ok.json()).success).toBe(true);
    expect((await call("not-an-id")).status).toBe(400);
    expect((await call("A404")).status).toBe(404);
    vi.stubGlobal("fetch", vi.fn(async () => json({}, 503)));
    const down = await call("A1");
    expect(down.status).toBe(503);
    expect(down.headers.get("cache-control")).toBe("no-store");
  });
});
