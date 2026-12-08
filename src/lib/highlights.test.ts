import { describe, expect, it } from "vitest";
import { build, emptyHighlights, memoryHighlights, MIN_CLICKS, MIN_PEOPLE, normalizeQuery, offHighlights, postText, rank, rankSearches, readHighlights, resolveKey, TOP_N } from "./highlights";
import { Highlights } from "./schema";
import type { Row } from "./posthog-query";

const row = (key: string, people: number, prev = 0, views = people, label: string | null = null): Row => [key, label, people, prev, views];

describe("MW.highlights.rank", () => {
  it("score = people + rise; ties → views, then key", () => {
    const r = rank("paper", [row("1706.03762", 10, 10, 20), row("2605.15156", 6, 1, 7), row("2106.09685", 6, 1, 9)]);
    expect(r.map((i) => [i.key, i.score])).toEqual([["2106.09685", 11], ["2605.15156", 11], ["1706.03762", 10]]);
  });

  it(`floor: fewer than ${MIN_PEOPLE} people never shows`, () => {
    expect(rank("author", [row("A5103024730", 1, 0, 50, "Solo")])).toEqual([]);
  });

  it("re-validates keys: junk, script tags and non-ids are dropped (H5)", () => {
    const r = rank("paper", [row("<script>alert(1)</script>", 99), row("drop table", 50), row("1706.03762", 3)]);
    expect(r.map((i) => i.key)).toEqual(["1706.03762"]);
    expect(rank("author", [row("Jane Q Private", 9)])).toEqual([]);
    expect(rank("repo", [row("not a repo at all", 9)])).toEqual([]);
  });

  it("three anonymous ids typing the same free text cannot reach the page: only resolved keys rank", () => {
    const h = build({ paper: [row("some offensive string", 3)], author: [row("some offensive string", 3)], repo: [row("some offensive string", 3)] }, "fixture", "2026-12-08T00:00:00Z");
    expect(JSON.stringify(h)).not.toContain("offensive");
    expect(h.status).toBe("empty");
  });

  it("normalises versions and merges duplicate keys, keeping the bigger row", () => {
    const r = rank("paper", [row("1706.03762v5", 4), row("1706.03762", 9)]);
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ key: "1706.03762", people: 9, href: "/abs/1706.03762" });
  });

  it(`keeps only the top ${TOP_N}`, () => {
    const rows = Array.from({ length: 9 }, (_, n) => row(`2401.0000${n + 1}`, 10 - n));
    expect(rank("paper", rows)).toHaveLength(TOP_N);
  });

  it("labels: event title, else seed title, else key; author ids upper-cased; control chars stripped", () => {
    expect(resolveKey("paper", "1706.03762", null)?.label).toBe("Attention is All you Need");
    expect(resolveKey("paper", "2401.00001", "  A\u0007  title ")?.label).toBe("A title");
    expect(resolveKey("author", "a5103024730", null)).toMatchObject({ key: "A5103024730", href: "/author/A5103024730" });
    expect(resolveKey("repo", "https://github.com/moov-io/watchman", null)).toMatchObject({ key: "moov-io/watchman", href: "/repo/moov-io/watchman" });
  });

  it("marks new and keeps prevPeople", () => {
    const [a] = rank("repo", [row("moov-io/watchman", 3, 0)]);
    expect(a).toMatchObject({ isNew: true, prevPeople: 0, score: 6 });
  });
});

describe("MW.highlights.rank — searches (ADR 0014)", () => {
  it("S5: normalises; drops (never trims) queries with odd characters, emails, long digit runs, or > 80 chars", () => {
    expect(normalizeQuery("  ArXiv   Citation Graph ")).toBe("arxiv citation graph");
    expect(normalizeQuery("arxiv 2106.09685")).toBe("arxiv 2106.09685");
    expect(normalizeQuery("lineage-graph.vercel.app")).toBe("lineage-graph.vercel.app");
    expect(normalizeQuery("jane@example.com papers")).toBeNull();
    expect(normalizeQuery("call 5551234567")).toBeNull();
    expect(normalizeQuery("<script>alert(1)</script>")).toBeNull();
    expect(normalizeQuery("引用グラフ")).toBeNull();
    expect(normalizeQuery("a".repeat(81))).toBeNull();
    expect(normalizeQuery("   ")).toBeNull();
  });

  it(`S6: clicks ≥ ${MIN_CLICKS}; score = clicks + rise; ties → impressions, then query; merges case variants`, () => {
    const r = rankSearches(
      [["arxiv citation graph", 10, 300, 6], ["paper lineage", 6, 50, 3], ["Paper  Lineage", 2, 10, 2.04], ["git log papers", 8, 90, 2], ["rare", 2, 400, 1]],
      [["arxiv citation graph", 10, 250, 7], ["paper lineage", 1, 20, 4]],
    );
    expect(r.map((s) => [s.query, s.clicks, s.score])).toEqual([["git log papers", 8, 16], ["paper lineage", 8, 15], ["arxiv citation graph", 10, 10]]);
    expect(r[1]).toMatchObject({ prevClicks: 1, impressions: 60, position: 2, isNew: false });
    expect(r[0].isNew).toBe(true);
  });

  it("build: searchesStatus follows the input; a searches-only week still counts as ok", () => {
    const none = { paper: [], author: [], repo: [] };
    expect(build(none, "blob", "t").searchesStatus).toBe("off");
    expect(build(none, "blob", "t", { status: "unavailable", cur: [], prev: [] })).toMatchObject({ searchesStatus: "unavailable", searches: [], status: "empty" });
    expect(build(none, "blob", "t", { status: "ok", cur: [["x y", 1, 5, 1]], prev: [] })).toMatchObject({ searchesStatus: "empty", status: "empty" });
    const h = build(none, "blob", "t", { status: "ok", cur: [["arxiv citation graph", 5, 50, 4]], prev: [] });
    expect(h).toMatchObject({ status: "ok", searchesStatus: "ok" });
    expect(h.post).toContain('Searches that found Lineage\n1. "arxiv citation graph" (5 clicks, new)');
  });

  it("S8: a payload stored before ADR 0014 (no searches fields) still parses", () => {
    const old = { ...build({ paper: [row("1706.03762", 3)], author: [], repo: [] }, "blob", "t") } as Record<string, unknown>;
    delete old.searches; delete old.searchesStatus;
    expect(Highlights.parse(old)).toMatchObject({ searches: [], searchesStatus: "off" });
  });
});

describe("post text for other platforms", () => {
  it("post lists every section with links; postShort ≤ 280 chars", () => {
    const papers = rank("paper", [row("1706.03762", 40, 10, 50, "Attention Is All You Need"), row("2106.09685", 20, 0, 20, "L".repeat(200)), row("2005.11401", 10, 0, 10)]);
    const authors = rank("author", [row("A5103024730", 5, 5, 5, "Ashish Vaswani")]);
    const { post, postShort } = postText({ papers, authors, repos: [] });
    expect(post).toContain("Papers\n1. Attention Is All You Need (40 people, ↑30) https://lineage-graph.vercel.app/abs/1706.03762");
    expect(post).toContain("Authors\n1. Ashish Vaswani (5 people, =)");
    expect(post).not.toContain("Repos");
    expect(postShort.length).toBeLessThanOrEqual(280);
    expect(postShort).toContain("Attention Is All You Need");
  });
  it("nothing ranked → empty post strings", () => {
    expect(postText({ papers: [], authors: [], repos: [] })).toEqual({ post: "", postShort: "" });
  });
});

describe("MW.highlights.read", () => {
  it("fixture mode → zod-valid ok payload built from fixtures/highlights", async () => {
    const h = await readHighlights({ HIGHLIGHTS_SOURCE: "fixture" });
    expect(Highlights.safeParse(h).success).toBe(true);
    expect(h).toMatchObject({ status: "ok", source: "fixture" });
    expect(h.papers[0].key).toBe("2605.15156"); // 29 + 23 rise beats 41 + 3
    expect(JSON.stringify(h)).not.toContain("script");
    expect(h.authors.map((a) => a.key)).not.toContain("A9999999999"); // 1 person: under the floor
    expect(h.searchesStatus).toBe("ok");
    expect(h.searches.map((s) => s.query)).toEqual(["arxiv citation graph", "paper lineage visualization", "who cites attention is all you need", "git log for papers"]);
    expect(h.searches[0].clicks).toBe(16); // "ARXIV  citation graph" merged in
    expect(JSON.stringify(h)).not.toContain("5551234567");
  });
  it("no store → off; stored payload → served; store error → unavailable", async () => {
    expect((await readHighlights({}, offHighlights)).status).toBe("off");
    const stored = build({ paper: [row("1706.03762", 3)], author: [], repo: [] }, "blob", "2026-12-08T06:00:00Z");
    expect(await readHighlights({}, memoryHighlights(stored))).toEqual(stored);
    expect((await readHighlights({}, memoryHighlights(null))).status).toBe("off");
    const broken = { name: "blob" as const, get: async () => { throw new Error("blob down"); }, put: async () => {} };
    expect((await readHighlights({}, broken)).status).toBe("unavailable");
  });
  it("empty payloads are schema-valid", () => {
    expect(Highlights.safeParse(emptyHighlights("off", "x")).success).toBe(true);
  });
});
