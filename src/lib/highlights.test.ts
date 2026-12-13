import { describe, expect, it } from "vitest";
import { build, emptyHighlights, memoryHighlights, MIN_PEOPLE, offHighlights, postText, rank, readHighlights, resolveKey, TOP_N } from "./highlights";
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
