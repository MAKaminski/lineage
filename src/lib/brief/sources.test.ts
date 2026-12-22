import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { extractFromJats, MAX_CHARS } from "./extract";
import type { BriefDraft } from "./schema";
import { briefText, serveBrief } from "./serve";
import { memoryBriefStore } from "./store";
import type { WriteResult } from "./write";

const jats = readFileSync("fixtures/brief/sample.jats.xml", "utf8");
const HEX = "ab".repeat(20);
const DOI = "10.64898/2026.02.11.25340000";
const LINK = `https://www.medrxiv.org/content/${DOI}v1.full.pdf`;
const XML_URL = "https://www.medrxiv.org/content/early/2026/02/18/2026.02.11.25340000.source.xml";

const draft: BriefDraft = {
  purpose: "Show that speech reveals low mood.", discovered: ["Accuracy is 0.84 against 0.71 for text."],
  verdicts: [],
  dollars: { summary: "s", math: ["m"], assumptions: ["Assumed: x"] },
  metrics: [{ label: "Accuracy", value: 0.84, baseline: 0.71, baselineName: "Text", betterIs: "higher" }],
  flow: [{ step: "a", detail: "b" }, { step: "c", detail: "d" }], benefits: [], costs: [],
};
const writer = () => vi.fn(async (): Promise<WriteResult> => ({ draft, model: "m", usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, usd: 0.04 } }));

type Reply = () => Response;
const notFound: Reply = () => new Response("", { status: 404 });
const rows = (extra: object = {}) => ({ collection: [
  { title: "Spotting Low Mood from Speech", abstract: "Accuracy is 0.84 against 0.71.", version: "1", jatsxml: "https://www.medrxiv.org/old.source.xml" },
  { title: "Spotting Low Mood from Speech", abstract: "Accuracy is 0.84 against 0.71.", version: "2", jatsxml: XML_URL, ...extra },
] });
/** Fakes every upstream by URL fragment; anything not listed is a 404. */
function web(over: Record<string, Reply> = {}) {
  const table: Record<string, Reply> = {
    "api.semanticscholar.org": () => Response.json({ paperId: HEX, title: "Spotting Low Mood from Speech", externalIds: { DOI }, abstract: null }),
    "/details/medrxiv/": () => Response.json(rows()),
    "/details/biorxiv/": () => Response.json({ messages: [{ status: "no posts found" }], collection: [] }),
    [XML_URL]: () => new Response(jats),
    ...over,
  };
  const urls: string[] = [];
  const f = vi.fn(async (u: string | URL | Request) => { const url = String(u); urls.push(url); return (Object.entries(table).find(([k]) => url.includes(k))?.[1] ?? notFound)(); });
  return { fetchImpl: f as unknown as typeof fetch, urls };
}
const now = new Date("2026-12-22T15:00:00Z");
const base = { capUsd: 1, now };

describe("MW.brief.extract: JATS (ADR 0016)", () => {
  const p = extractFromJats(jats, "medRxiv")!;
  it("golden: title, abstract, nested sections, tables, image-table captions", () => {
    expect(p).toMatchObject({ arxivId: null, title: "Spotting Low Mood from Speech", source: "full-text", sourceName: "medRxiv" });
    expect(p.text).toContain("in 275 people");
    expect(p.text).toContain("## 3. RESULTS\nOpening line");
    expect(p.text).toContain("## 3.1. Scenario A");
    expect(p.text).toContain("0.79 & specificity 0.88");
    expect(p.text).toContain("Table 2: Scanned table, 3 scenarios.");
    expect(p.text).toContain("Figure 1: Pipeline overview.");
    expect(p.tables).toEqual([{ caption: "Table 1: Scores by model.", rows: [["Model", "Accuracy"], ["Text", "0.71"], ["Speech", "0.84"]] }]);
  });
  it("citation marks, teaser, acknowledgements and references stay out", () => {
    for (const n of ["9191", "4242", "7777", "2099"]) expect(p.text).not.toContain(n);
  });
  it("a subsection of Results is kept in full; a long paper keeps its discussion", () => {
    const at = (n: number) => extractFromJats(jats.replace("FILLER", "word ".repeat(n)), "medRxiv")!.text;
    expect(at(500)).toContain("specificity 0.88"); // 2,500 chars: past the 800 cap for minor sections
    const many = jats.replace('<sec id="s4">', `${Array.from({ length: 30 }, (_, i) => `<sec><title>Results ${i}</title><p>${"word ".repeat(1500)}</p></sec>`).join("")}<sec id="s4">`);
    const long = extractFromJats(many, "medRxiv")!.text;
    expect(long.length).toBeLessThanOrEqual(MAX_CHARS);
    expect(long).toContain("Closing point.");
    expect(long).toContain("Speech | 0.84");
  });
  it("must-refuse: not a paper → null; front matter only → abstract", () => {
    expect(extractFromJats("<html><body>Just a moment</body></html>", "x")).toBeNull();
    expect(extractFromJats(jats.replace(/<body>[\s\S]*<\/body>/, ""), "PubMed Central")?.source).toBe("abstract");
  });
});

describe("MW.brief.serve: papers not on arXiv (ADR 0016)", () => {
  afterEach(() => vi.useRealTimers());

  it("medRxiv link → brief from the latest version's full text, stored under the graph's key", async () => {
    const store = memoryBriefStore(); const write = writer(); const w = web();
    const r = await serveBrief(LINK, { ...base, store, write, fetchImpl: w.fetchImpl });
    if (!r.ok) throw new Error(r.error.message);
    expect(r.brief).toMatchObject({ key: `s2:${HEX}`, arxivId: null, source: "full-text", sourceName: "medRxiv", partial: false, unverified: [] });
    expect(r.brief.retryText).toBeUndefined();
    expect(w.urls).toContain(XML_URL);
    expect(briefText(r.brief, "u")).toMatch(/^Spotting Low Mood from Speech \(medRxiv\)\n/);
    const n = w.urls.length;
    expect(await serveBrief(`s2:${HEX}`, { ...base, store, write, fetchImpl: w.fetchImpl })).toMatchObject({ ok: true, fresh: false });
    expect(w.urls.length).toBe(n); // a stored brief asks no one
    expect(write).toHaveBeenCalledTimes(1);
  });
  it("a DOI Semantic Scholar has not indexed still gets a brief, reused once it is indexed", async () => {
    const store = memoryBriefStore(); const write = writer();
    const a = await serveBrief(DOI, { ...base, store, write, fetchImpl: web({ "api.semanticscholar.org": notFound }).fetchImpl });
    expect(a).toMatchObject({ ok: true, brief: { key: `doi:${DOI}`, partial: false } });
    expect(await serveBrief(`s2:${HEX}`, { ...base, store, write, fetchImpl: web().fetchImpl })).toMatchObject({ ok: true, fresh: false });
    expect(write).toHaveBeenCalledTimes(1);
  });
  it("full text refused → abstract brief, re-read a day later and upgraded", async () => {
    const store = memoryBriefStore(); const write = writer();
    const blocked = web({ [XML_URL]: () => new Response("error code: 1015", { status: 429 }) }).fetchImpl;
    const a = await serveBrief(LINK, { ...base, store, write, fetchImpl: blocked });
    expect(a).toMatchObject({ ok: true, cache: "public, s-maxage=86400", brief: { source: "abstract", sourceName: "medRxiv", partial: true, retryText: true } });
    const later = { ...base, now: new Date("2026-12-24T15:00:00Z"), store, write };
    expect(await serveBrief(LINK, { ...later, fetchImpl: blocked })).toMatchObject({ ok: true, fresh: false, brief: { partial: true } });
    expect(write).toHaveBeenCalledTimes(1); // still refused: no second model call
    expect(await serveBrief(LINK, { ...later, fetchImpl: web().fetchImpl })).toMatchObject({ ok: true, fresh: true, brief: { partial: false, source: "full-text" } });
  });
  it("journal DOI with a PMC copy → full text; a DOI that is on arXiv uses the arXiv path", async () => {
    const s2 = (ids: object) => ({ "api.semanticscholar.org": () => Response.json({ paperId: HEX, title: "Spotting Low Mood from Speech", externalIds: ids }) });
    const pmc = await serveBrief("10.1038/abc", { ...base, store: memoryBriefStore(), write: writer(), fetchImpl: web({ ...s2({ DOI: "10.1038/abc", PubMedCentral: "8371605" }), "efetch.fcgi?db=pmc&id=8371605": () => new Response(jats) }).fetchImpl });
    expect(pmc).toMatchObject({ ok: true, brief: { sourceName: "PubMed Central", partial: false } });
    const ax = await serveBrief("10.1038/abc", { ...base, store: memoryBriefStore(), write: writer(), fetchImpl: web({ ...s2({ ArXiv: "2612.13142" }), "arxiv.org/html/": () => new Response(readFileSync("fixtures/brief/sample.html", "utf8")) }).fetchImpl });
    expect(ax).toMatchObject({ ok: true, brief: { key: "2612.13142", arxivId: "2612.13142", source: "arxiv-html" } });
  });
  it("Europe PMC's abstract is used only when the title agrees", async () => {
    const run = (title: string) => serveBrief("10.1145/x", { ...base, store: memoryBriefStore(), write: writer(), fetchImpl: web({
      "api.semanticscholar.org": () => Response.json({ paperId: HEX, title: "Spotting Low Mood from Speech", externalIds: { DOI: "10.1145/x" } }),
      "europepmc/webservices": () => Response.json({ resultList: { result: [{ title, abstractText: "<h4>Aim</h4> Accuracy is 0.84 against 0.71." }] } }),
    }).fetchImpl });
    expect(await run("Spotting low mood from speech.")).toMatchObject({ ok: true, brief: { sourceName: "Europe PMC", partial: true } });
    expect(await run("Mild Cognitive Impairment")).toMatchObject({ ok: false, status: 422, error: { kind: "no_text" } });
  });
  it("Semantic Scholar busy → 502, nothing written or stored", async () => {
    vi.useFakeTimers();
    const store = memoryBriefStore(); const write = writer();
    const p = serveBrief(`s2:${HEX}`, { ...base, store, write, fetchImpl: web({ "api.semanticscholar.org": () => new Response("", { status: 429 }) }).fetchImpl });
    await vi.runAllTimersAsync();
    expect(await p).toMatchObject({ ok: false, status: 502, cache: "no-store", error: { kind: "upstream" } });
    expect(write).not.toHaveBeenCalled();
    expect(store.data.size).toBe(0);
  });
});
