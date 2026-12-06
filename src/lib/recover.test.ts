import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { classifyRef } from "./classify";
import { buildGraph } from "./graph";
import type { OAWork } from "./openalex";
import { recordedSearches, replayOpenAlex } from "./oa-replay";
import { duplicateOf, MAX_SEARCHES, matchWork, normTitle, recoverReferences, searchQueries } from "./recover";
import { sankeyImbalance } from "./sankey";
import { RawBundle } from "./schema";

const SEEDS = ["1706.03762", "2005.11401", "2106.09685", "2202.05262", "2605.15156"];
const raw = (id: string) => RawBundle.parse(JSON.parse(readFileSync(`fixtures/min/${id}.json`, "utf8")));
/** OpenAlex title.search responses recorded 2026-12-05 by scripts/recover-record.ts. */
const RECORDED = recordedSearches() as Record<string, OAWork[]>;
const replay = (log?: string[]) => replayOpenAlex(RECORDED, log);

const REAL = new Set(["1706.03762#37", "1706.03762#40", "2106.09685#9", "2202.05262#37", "2202.05262#39", "2605.15156#80"]);

describe("MW.ref.recover rule steps", () => {
  it("normTitle folds case, accents, punctuation and line-break hyphens", () => {
    expect(normTitle("Memorizing trans-formers")).toBe(normTitle("Memorizing Transformers"));
    expect(normTitle("Transformers: State-of-the-Art NLP")).toBe("transformersstateoftheartnlp");
    expect(normTitle("Michał")).toBe("michal");
  });
  it("searchQueries keeps the title as written and adds a joined retry only for a possible line break", () => {
    expect(searchQueries("Memorizing trans-formers")).toEqual(["Memorizing trans-formers", "Memorizing transformers"]);
    expect(searchQueries("Transformers: State-of-the-Art Natural Language Processing")).toEqual(["Transformers State-of-the-Art Natural Language Processing"]);
    expect(searchQueries("GPT-J-6B: A 6 Billion Parameter Model")).toEqual(["GPT-J-6B A 6 Billion Parameter Model"]);
  });
  const w = (title: string, year: number | null, cites = 0, id = "W1") => ({ id: `https://openalex.org/${id}`, title, publication_year: year, cited_by_count: cites }) as OAWork;
  it("matchWork: exact title and |Δyear| ≤ 1 only", () => {
    expect(matchWork({ title: "Memorizing Transformers", year: 2022 }, [w("Memorizing Transformers", 2021)])?.id).toBe("https://openalex.org/W1");
    expect(matchWork({ title: "Memorizing Transformers", year: 2022 }, [w("Memorizing Transformers", 2024)])).toBeNull();
    expect(matchWork({ title: "A decomposable attention model", year: 2016 }, [w("A Decomposable Attention Model for Natural Language Inference", 2016)])).toBeNull();
  });
  it("matchWork: no year needs exactly one exact match; two years-equal matches take the more cited", () => {
    expect(matchWork({ title: "Memorizing Transformers", year: null }, [w("Memorizing Transformers", 2022)])).not.toBeNull();
    expect(matchWork({ title: "Memorizing Transformers", year: null }, [w("Memorizing Transformers", 2022), w("Memorizing transformers", 2025, 0, "W2")])).toBeNull();
    expect(matchWork({ title: "Memorizing Transformers", year: 2022 }, [w("Memorizing Transformers", 2022, 3, "W1"), w("Memorizing Transformers", 2022, 900, "W2")])?.id).toBe("https://openalex.org/W2");
  });
  it("matchWork: short or one-word titles never match", () => {
    expect(matchWork({ title: "DeepMind", year: null }, [w("DeepMind", null)])).toBeNull();
    expect(matchWork({ title: "Neural nets", year: 2020 }, [w("Neural nets", 2020)])).toBeNull();
  });
  it("duplicateOf: a garbled row whose tail is a resolved title", () => {
    const resolved = [{ id: "d76c", norm: normTitle("Multi-task Sequence to Sequence Learning") }, { id: "x", norm: normTitle("Learning") }];
    expect(duplicateOf("Le , Ilya Sutskever , Oriol Vinyals , and Lukasz Kaiser . Multitask sequence to sequence learning", resolved)).toBe("d76c");
    expect(duplicateOf("Deep Learning", resolved)).toBeNull(); // "learning" is too short to be a tail
  });
});

describe("MW.ref.recover accept (26 golden rows, recorded OpenAlex)", () => {
  it("resolves ≥ 3 of the 6 real detached works: 2 by exact title, 1 duplicate", async () => {
    const got: Record<string, string> = {};
    let calls = 0;
    for (const id of SEEDS) {
      const before = raw(id);
      const { raw: after, stats } = await recoverReferences(before, replay());
      calls += stats?.calls ?? 0;
      after.references.forEach((r, i) => { if (r.resolution) got[`${id}#${i}`] = r.resolution; });
    }
    expect(got).toEqual({ "1706.03762#40": "duplicate", "2106.09685#9": "title-match", "2605.15156#80": "title-match" });
    expect(Object.keys(got).every((k) => REAL.has(k))).toBe(true);
    // 5 searched rows (#40 is a 0-call duplicate) + 1 retry for "trans-formers"
    expect(calls).toBe(6);
  });
  it("matches 0 of the 20 junk rows, even when searched directly", () => {
    const junk = SEEDS.flatMap((id) => raw(id).references.map((r, i) => ({ key: `${id}#${i}`, p: r.citedPaper })).filter(({ key, p }) => !p?.paperId && !REAL.has(key)));
    expect(junk).toHaveLength(20);
    expect(junk.every(({ p }) => classifyRef(p?.title, { resolved: false, authorCount: 0 }) === "notCitation")).toBe(true);
    const matched = junk.filter(({ p }) => searchQueries(p!.title!).some((q) => q in RECORDED && matchWork({ title: p!.title!, year: p!.year ?? null }, RECORDED[q])));
    expect(matched).toEqual([]);
  });
  it("the recovered row keeps its S2 citing sentences and takes the OpenAlex id, authors and year", async () => {
    const before = raw("2605.15156");
    const { raw: after } = await recoverReferences(before, replay());
    const r = after.references[80];
    expect(r.citedPaper?.paperId).toBe("W4225909425");
    expect(r.citedPaper?.year).toBe(2022);
    expect((r.citedPaper?.authors ?? []).length).toBeGreaterThan(0);
    expect(r.contexts).toEqual(before.references[80].contexts);
    expect(r.intents).toEqual(before.references[80].intents);
  });
  it("in the graph: recovered counted, duplicate folded at 0 points, Sankey conserves", async () => {
    const { raw: a } = await recoverReferences(raw("2605.15156"), replay());
    const g = buildGraph(a, "2605.15156", { source: "fixture", s2Calls: 0 });
    expect(g.meta.recovered).toBe(1);
    const n = g.nodes.find((x) => x.id === "W4225909425")!;
    expect(n).toMatchObject({ resolved: true, resolution: "title-match", year: 2022 });
    expect(Object.values(sankeyImbalance(g.sankey)).every((v) => v === 0)).toBe(true);

    const { raw: b } = await recoverReferences(raw("1706.03762"), replay());
    const h = buildGraph(b, "1706.03762", { source: "fixture", s2Calls: 0 });
    expect(h.meta.skipped).toEqual({ notCitation: 0, duplicate: 1, pointsRemoved: 1 });
    expect(h.stats.refs).toBe(40); // 41 before: the garbled repeat no longer counts
    expect(h.nodes.filter((x) => x.kind === "duplicate").every((x) => x.points === 0)).toBe(true);
    expect(h.sankey.find((e) => e.to === "duplicate")!.value).toBe(1);
    expect(Object.values(sankeyImbalance(h.sankey)).every((v) => v === 0)).toBe(true);
  });
});

describe("MW.ref.recover never fails the request", () => {
  it("an OpenAlex error leaves rows detached and is counted", async () => {
    const down = (async () => { throw new TypeError("fetch failed"); }) as typeof fetch;
    const before = raw("2106.09685");
    const { raw: after, stats } = await recoverReferences(before, down);
    expect(after.references[9].citedPaper?.paperId).toBeFalsy();
    expect(stats).toMatchObject({ recovered: 0, errors: 1 });
  });
  it("skips OpenAlex-sourced bundles and bundles with nothing detached (0 calls)", async () => {
    const log: string[] = [];
    const b = raw("2106.09685");
    expect((await recoverReferences({ ...b, refSource: "openalex" }, replay(log))).stats).toBeNull();
    expect((await recoverReferences(raw("2005.11401"), replay(log))).stats).toBeNull();
    expect(log).toEqual([]);
  });
  it("searches at most MAX_SEARCHES rows per scrape", async () => {
    const b = raw("2106.09685");
    const row = b.references[9];
    const many = { ...b, references: Array.from({ length: MAX_SEARCHES + 5 }, (_, i) => ({ ...row, citedPaper: { ...row.citedPaper!, title: `Unrecorded real work number ${i} title` } })) };
    const empty = (async () => new Response(JSON.stringify({ results: [] }), { status: 200 })) as typeof fetch;
    const { stats } = await recoverReferences(many, empty);
    expect(stats!.calls).toBe(MAX_SEARCHES);
    expect(stats!.misses).toBe(MAX_SEARCHES + 5);
  });
  it("is idempotent: a stored bundle is not searched again", async () => {
    const { raw: once } = await recoverReferences(raw("2605.15156"), replay());
    const log: string[] = [];
    const again = await recoverReferences(once, replay(log));
    // the 2605 row is resolved now; anything still detached was a miss and gets one more try only on a fresh scrape
    expect(again.raw.references[80].resolution).toBe("title-match");
    expect(log.every((q) => q in RECORDED)).toBe(true);
  });
});
