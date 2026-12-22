import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { extractFromAtom, extractFromHtml, extractPaper, texToText } from "./extract";
import type { BriefDraft, PaperText } from "./schema";
import { briefText, serveBrief } from "./serve";
import { memoryBriefStore } from "./store";
import { validateDraft } from "./validate";
import { costUsd, resolveRoute, unstring, writeBrief, type WriteResult } from "./write";

const html = readFileSync("fixtures/brief/sample.html", "utf8");
const atom = readFileSync("fixtures/brief/abstract.xml", "utf8");

/** Golden draft: every finding number is printed in the sample paper. */
const golden: BriefDraft = {
  purpose: "Prove that grouping a card's transactions by merchant beats flat sequence models.",
  discovered: ["Entity forecast error falls from 0.9666 to 0.4591 sMAPE.", "Fraud PR-AUC rises from 0.0091 to 0.0219."],
  verdicts: [{ subject: "Grouped model", relation: "better_than", object: "XGBoost", measure: "Fraud PR-AUC", subjectValue: "0.0219", objectValue: "0.0091", betterIs: "higher", when: null }],
  dollars: { summary: "About 58% lower review cost per fraud caught.", math: ["0.0219 / 0.0091 = 2.4× precision", "1 − 1/2.4 = 58% lower cost per catch"], assumptions: ["Assumed: review cost per alert is constant"] },
  metrics: [{ label: "Fraud PR-AUC", value: 0.0219, baseline: 0.0091, baselineName: "XGBoost", betterIs: "higher" }],
  flow: [{ step: "Group", detail: "Split by merchant" }, { step: "Sequence", detail: "Model each group" }],
  benefits: ["Coherent forecasts"], costs: ["Monthly aggregates only"],
};
const fakeWrite = (draft: BriefDraft = golden) => vi.fn(async (): Promise<WriteResult> => ({ draft, model: "claude-sonnet-5-5", usage: { input: 9000, output: 1500, cacheRead: 0, cacheWrite: 0, usd: 0.0495 } }));
const fetchHtml = vi.fn(async (url: string | URL | Request) => (String(url).includes("/html/") ? new Response(html) : new Response("", { status: 404 }))) as unknown as typeof fetch;

describe("MW.brief.extract (rules)", () => {
  it("golden: title, abstract with math alttext, key sections, tables, no bibliography", () => {
    const p = extractFromHtml("2612.13142", html)!;
    expect(p.title).toBe("Grouped Transformers for Card Cashflow");
    expect(p.text).toContain("0.9666 to 0.4591");
    expect(p.text).toContain("10.9");
    expect(p.text).toContain("## 4 Results");
    expect(p.text).not.toContain("Some ref 2099");
    expect(p.tables.map((t) => t.caption)).toEqual(["Table 3: Main results.", "Table 4: Ablation."]);
    expect(p.tables[0].rows[2]).toEqual(["Ours", "0.4591", "0.0219"]);
  });
  it("edge: abstract-only fallback is partial", async () => {
    const f = vi.fn(async (url: string | URL | Request) => (String(url).includes("/html/") ? new Response("", { status: 404 }) : new Response(atom))) as unknown as typeof fetch;
    const p = await extractPaper("2612.30145", f);
    expect(p.source).toBe("arxiv-abstract");
    expect(p.tables).toEqual([]);
    expect(extractFromAtom("x", "<feed></feed>")).toBeNull();
  });
  it("TeX in table headers reads as text; numbers survive", () => {
    expect(texToText("sMAPE {}_{\\text{G}}\\,\\downarrow")).toBe("sMAPE _G ↓");
    expect(texToText("HAT-GPT-S (Stage 1 + \\mathcal{L}_{\\text{agg}} )")).toBe("HAT-GPT-S (Stage 1 + L_agg )");
    expect(texToText("10^{-5}")).toBe("10^-5");
    expect(texToText("\\{0.25,0.5,0.75\\}")).toBe("0.25,0.5,0.75");
  });
  it("must-refuse: a page with no abstract and no sections is not a paper", () => {
    expect(extractFromHtml("x", "<html><body><p>Not found</p></body></html>")).toBeNull();
  });
});

describe("MW.brief.validate (rules)", () => {
  const src = extractFromHtml("2612.13142", html)!.text;
  it("golden passes with nothing unverified", () => {
    expect(validateDraft(golden, src).unverified).toEqual([]);
  });
  it("an invented finding number is flagged; an invented metric is dropped from charts", () => {
    const bad = { ...golden, discovered: [...golden.discovered, "Latency falls 9.99%."], metrics: [...golden.metrics, { label: "Made up", value: 77.7, baseline: null, baselineName: null, betterIs: "higher" as const }] };
    const r = validateDraft(bad, src);
    expect(r.unverified).toContain("9.99");
    expect(r.draft.metrics.map((m) => m.label)).toEqual(["Fraud PR-AUC"]);
  });
  it("verdicts: contradicted or unprinted rows are dropped and flagged; the rest stay", () => {
    const [ok] = golden.verdicts;
    const r = validateDraft({ ...golden, verdicts: [ok, { ...ok, object: "Flipped", relation: "worse_than" }, { ...ok, object: "Invented", objectValue: "77.7%" }, { ...ok, object: "Lower wins", subjectValue: "0.4591", objectValue: "0.9666", betterIs: "lower" }, { ...ok, relation: "no_effect_on", object: "Latency", measure: null, subjectValue: null, objectValue: null, betterIs: null }] }, src);
    expect(r.draft.verdicts.map((v) => v.object)).toEqual(["XGBoost", "Lower wins", "Latency"]);
    expect(r.unverified).toEqual(["Grouped model worse than Flipped (dropped: numbers say otherwise)", "Grouped model better than Invented (dropped: number not in the paper)"]);
  });
  it("normalizes commas and trailing zeros", () => {
    const r = validateDraft({ ...golden, discovered: ["Training used 1886.7 GPU hours, fraud rate 0.040%."] }, src);
    expect(r.unverified).toEqual([]);
  });
});

describe("MW.brief.serve", () => {
  const now = new Date("2026-12-21T15:00:00Z");
  it("first lookup writes once, stores, records spend; second lookup costs nothing", async () => {
    const store = memoryBriefStore(); const write = fakeWrite();
    const a = await serveBrief("https://arxiv.org/abs/2612.13142v1", { store, write, fetchImpl: fetchHtml, capUsd: 1, now });
    expect(a.ok && a.fresh).toBe(true);
    expect((await store.spend("2026-12-21")).n).toBe(1);
    const b = await serveBrief("2612.13142", { store, write, fetchImpl: fetchHtml, capUsd: 1, now });
    expect(b.ok && !b.fresh).toBe(true);
    expect(write).toHaveBeenCalledTimes(1);
    if (a.ok) expect(a.brief).toMatchObject({ key: "2612.13142", source: "arxiv-html", partial: false, unverified: [] });
  });
  it("over the daily cap → 429 budget, no model call", async () => {
    const store = memoryBriefStore(); await store.addSpend("2026-12-21", 0.95); const write = fakeWrite();
    const r = await serveBrief("2612.13142", { store, write, fetchImpl: fetchHtml, capUsd: 1, now });
    expect(r.ok).toBe(false);
    if (!r.ok) { expect(r.status).toBe(429); expect(r.error.kind).toBe("budget"); expect(r.error.retryAfter).toBe(9 * 3600); }
    expect(write).not.toHaveBeenCalled();
  });
  it("bad id → 400", async () => {
    const store = memoryBriefStore();
    expect(await serveBrief("nope", { store })).toMatchObject({ ok: false, status: 400 });
  });
  it("no API key → 503 not_configured, nothing stored", async () => {
    const store = memoryBriefStore();
    const r = await serveBrief("2612.13142", { store, fetchImpl: fetchHtml, capUsd: 1, now, write: (p: PaperText, o) => writeBrief(p, { ...o, route: null }) });
    expect(r).toMatchObject({ ok: false, status: 503, error: { kind: "not_configured" } });
    expect(store.data.size).toBe(0);
  });
  it("briefText leads with the Bottom line", async () => {
    const r = await serveBrief("2612.13142", { store: memoryBriefStore(), write: fakeWrite(), fetchImpl: fetchHtml, capUsd: 1, now });
    if (!r.ok) throw new Error("expected ok");
    expect(briefText(r.brief, "https://x/abs/2612.13142?tab=brief")).toMatch(/^Grouped Transformers.*\n\nPURPOSE: Prove[\s\S]*DISCOVERED:\n1\. [\s\S]*DETERMINED:\n1\. Grouped model — better than — XGBoost \(Fraud PR-AUC: 0\.0219 vs 0\.0091\)\n\nDOLLARS:/);
  });
});

describe("AI.brief.write (HTTP contract, model faked)", () => {
  it("sends a forced tool call with a cached system prompt and prices usage", async () => {
    const f = vi.fn(async (_u: string | URL | Request, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body));
      expect(body.tool_choice).toEqual({ type: "tool", name: "write_brief" });
      expect(body.system[0].cache_control).toEqual({ type: "ephemeral" });
      expect(Object.keys(body.tools[0].input_schema.properties)).toEqual(expect.arrayContaining(["dollars_summary", "dollars_math", "dollars_assumptions"]));
      const { dollars, ...rest } = golden;
      const input = { ...rest, dollars_summary: dollars.summary, dollars_math: JSON.stringify(dollars.math), dollars_assumptions: dollars.assumptions };
      return Response.json({ content: [{ type: "tool_use", name: "write_brief", input }], usage: { input_tokens: 12000, output_tokens: 2000, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } });
    }) as unknown as typeof fetch;
    const route = await resolveRoute({}, async () => "oidc-token");
    expect(route).toMatchObject({ url: "https://ai-gateway.vercel.sh/v1/messages", model: "anthropic/claude-sonnet-5.5", headers: { authorization: "Bearer oidc-token" } });
    const r = await writeBrief(extractFromHtml("2612.13142", html)!, { fetchImpl: f, route });
    expect(r.draft).toEqual(golden); // flat tool fields → nested dollars
    expect(r.usage.usd).toBeCloseTo(0.044, 5); // Gateway Sonnet 5.5: 12K × $2/M + 2K × $10/M
    expect(costUsd("claude-sonnet-5-5", { input: 12000, output: 2000, cacheRead: 0, cacheWrite: 0 })).toBeCloseTo(0.066, 5); // direct
  });
  it("route order: direct key, then Gateway key, then OIDC, else none", async () => {
    expect((await resolveRoute({ ANTHROPIC_API_KEY: "a", AI_GATEWAY_API_KEY: "g" }, async () => "o"))?.url).toBe("https://api.anthropic.com/v1/messages");
    expect((await resolveRoute({ AI_GATEWAY_API_KEY: "g" }, async () => "o"))?.headers.authorization).toBe("Bearer g");
    expect(await resolveRoute({}, async () => { throw new Error("no oidc"); })).toBeNull();
  });
  it("accepts array/object fields the model sent as JSON strings", () => {
    const sent = { ...golden, dollars: JSON.stringify(golden.dollars), flow: JSON.stringify(golden.flow) };
    expect(unstring(sent)).toEqual(golden);
    expect(unstring(JSON.stringify(golden))).toEqual(golden);
    expect(unstring({ purpose: "{not json" })).toEqual({ purpose: "{not json" });
  });
});

describe("fixtures/brief/brief.json (used by e2e)", () => {
  it("is a valid stored Brief", async () => {
    const { Brief } = await import("./schema");
    expect(Brief.safeParse(JSON.parse(readFileSync("fixtures/brief/brief.json", "utf8"))).success).toBe(true);
  });
});

describe("briefs index + $0 table refresh (ADR 0014 B11, B13)", () => {
  const now = new Date("2026-12-21T15:00:00Z");
  it("listBriefs returns stored briefs newest first", async () => {
    const { listBriefs } = await import("./serve");
    const store = memoryBriefStore();
    await serveBrief("2612.13142", { store, write: fakeWrite(), fetchImpl: fetchHtml, capUsd: 1, now });
    await serveBrief("2612.30145", { store, write: fakeWrite(), fetchImpl: fetchHtml, capUsd: 1, now: new Date("2026-12-21T16:00:00Z") });
    const r = await listBriefs(10, store);
    expect(r.total).toBe(2);
    expect(r.briefs.map((b) => b.key)).toEqual(["2612.30145", "2612.13142"]);
  });
  it("a stored brief below EXTRACT_VERSION gets its tables re-parsed with no model call", async () => {
    const store = memoryBriefStore(); const write = fakeWrite();
    const first = await serveBrief("2612.13142", { store, write, fetchImpl: fetchHtml, capUsd: 1, now });
    if (!first.ok) throw new Error("expected ok");
    await store.put("2612.13142", { ...first.brief, xv: undefined, tables: [{ caption: "old", rows: [["\\downarrow"]] }] });
    const again = await serveBrief("2612.13142", { store, write, fetchImpl: fetchHtml, capUsd: 1, now });
    expect(write).toHaveBeenCalledTimes(1);
    if (!again.ok) throw new Error("expected ok");
    expect(again.brief.tables[0].caption).toBe("Table 3: Main results.");
    expect(again.brief.purpose).toBe(first.brief.purpose);
    expect((await store.get("2612.13142"))?.xv).toBe(2);
  });
  it("a stored brief without verdicts is served at once, then rewritten once with its original date (ADR 0017)", async () => {
    const store = memoryBriefStore(); const write = fakeWrite(); const work: (() => Promise<unknown>)[] = [];
    const base = { store, write, fetchImpl: fetchHtml, capUsd: 1, later: (w: () => Promise<unknown>) => void work.push(w) };
    const first = await serveBrief("2612.13142", { ...base, now });
    if (!first.ok) throw new Error("expected ok");
    await store.put("2612.13142", { ...first.brief, verdicts: undefined, purpose: "old" });
    const next = { ...base, now: new Date("2026-12-23T15:00:00Z") };
    expect(await serveBrief("2612.13142", next)).toMatchObject({ ok: true, fresh: false, cache: "public, s-maxage=60", brief: { purpose: "old" } });
    expect(write).toHaveBeenCalledTimes(1);
    await Promise.all(work.map((w) => w()));
    expect(await serveBrief("2612.13142", next)).toMatchObject({ ok: true, brief: { verdicts: golden.verdicts, generatedAt: now.toISOString() } });
    expect(work).toHaveLength(1);
    expect(write).toHaveBeenCalledTimes(2);
    // A view that read an old copy of the brief schedules a rewrite, but the latest copy already has verdicts: nothing is paid.
    const real = store.get;
    store.get = async (k, o) => { const b = await real(k); return b && !o?.latest ? { ...b, verdicts: undefined } : b; };
    await serveBrief("2612.13142", next);
    await work[1]();
    expect(write).toHaveBeenCalledTimes(2);
  });
  it("ago() reads like a person", async () => {
    const { ago } = await import("./ago");
    const t = Date.parse("2026-12-21T15:00:00Z");
    expect(ago("2026-12-21T14:59:30Z", t)).toBe("just now");
    expect(ago("2026-12-21T14:57:00Z", t)).toBe("3 min ago");
    expect(ago("2026-12-21T10:00:00Z", t)).toBe("5 h ago");
  });
});
