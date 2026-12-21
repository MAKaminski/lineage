import { parsePaper } from "../parse";
import { EXTRACT_VERSION, ExtractError, extractPaper } from "./extract";
import type { Brief } from "./schema";
import { getBriefStore, type BriefStore } from "./store";
import { validateDraft } from "./validate";
import { RESERVE_USD, WriteError, writeBrief, type WriteResult } from "./write";

/**
 * MW.brief.serve — GET /api/brief/[id] and the paper_brief MCP tool.
 * Order (same as MW.graph.build): store → budget check → extract → write → validate → save → respond.
 * A stored brief is served forever at $0; only a paper's first lookup spends.
 */

export const CACHE_BRIEF = "public, s-maxage=2592000, stale-while-revalidate=2592000"; // 30 d: a stored brief never changes
const CACHE_NONE = "no-store";
export const dailyCapUsd = (env = process.env) => Number(env.BRIEF_DAILY_USD ?? 1);
export const utcDay = (d = new Date()) => d.toISOString().slice(0, 10);
const secondsToUtcMidnight = (d = new Date()) => Math.ceil((Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1) - d.getTime()) / 1000);

export type BriefError = { kind: "bad_id" | "not_arxiv" | "not_found" | "budget" | "not_configured" | "upstream"; message: string; retryAfter?: number };
export type BriefResult = { ok: true; brief: Brief; cache: string; fresh: boolean } | { ok: false; status: number; error: BriefError; cache: string };

export interface BriefDeps {
  store?: BriefStore;
  fetchImpl?: typeof fetch;
  write?: typeof writeBrief;
  capUsd?: number;
  now?: Date;
}

const inflight = new Map<string, Promise<BriefResult>>();

export async function serveBrief(raw: string, deps: BriefDeps = {}): Promise<BriefResult> {
  const ref = parsePaper(raw);
  if (!ref.ok) return { ok: false, status: 400, cache: CACHE_NONE, error: { kind: "bad_id", message: ref.error } };
  if (ref.kind !== "arxiv") return { ok: false, status: 422, cache: "public, s-maxage=86400", error: { kind: "not_arxiv", message: "Briefs read the paper's full text from arXiv, so they need an arXiv paper." } };
  const id = ref.id;
  const store = deps.store ?? getBriefStore();
  const stored = await store.get(id).catch(() => null);
  if (stored && (stored.xv ?? 1) >= EXTRACT_VERSION) return { ok: true, brief: stored, cache: CACHE_BRIEF, fresh: false };
  if (stored) {
    // Rule-owned fields changed (e.g. TeX cleanup in tables): re-parse them from arXiv for $0, keep the model's text.
    const paper = await extractPaper(id, deps.fetchImpl ?? fetch).catch(() => null);
    if (!paper) return { ok: true, brief: stored, cache: "public, s-maxage=3600", fresh: false };
    const upgraded: Brief = { ...stored, tables: paper.tables, xv: EXTRACT_VERSION };
    await store.put(id, upgraded).catch(() => {});
    return { ok: true, brief: upgraded, cache: CACHE_BRIEF, fresh: false };
  }
  const running = inflight.get(id);
  if (running) return running; // two tabs on a brand-new paper pay once
  const p = generate(id, store, deps).finally(() => inflight.delete(id));
  inflight.set(id, p);
  return p;
}

async function generate(id: string, store: BriefStore, deps: BriefDeps): Promise<BriefResult> {
  const now = deps.now ?? new Date();
  const day = utcDay(now);
  const e = process.env;
  if (!deps.write && !e.ANTHROPIC_API_KEY && !e.AI_GATEWAY_API_KEY && !e.VERCEL_OIDC_TOKEN && !e.VERCEL) return { ok: false, status: 503, cache: CACHE_NONE, error: { kind: "not_configured", message: "Briefs are not configured on this deployment (no AI Gateway or model access)." } }; // before fetching arXiv for nothing
  const cap = deps.capUsd ?? dailyCapUsd();
  const spent = await store.spend(day).catch(() => ({ usd: 0, n: 0 }));
  if (spent.usd + RESERVE_USD > cap) {
    const retryAfter = secondsToUtcMidnight(now);
    return { ok: false, status: 429, cache: CACHE_NONE, error: { kind: "budget", retryAfter, message: `Today's budget for new briefs ($${cap.toFixed(2)}, ${spent.n} papers) is used up. Briefs already written still open; new ones resume at 00:00 UTC.` } };
  }
  try {
    const paper = await extractPaper(id, deps.fetchImpl ?? fetch);
    const write = deps.write ?? writeBrief;
    let out: WriteResult;
    try {
      out = await write(paper, { fetchImpl: deps.fetchImpl });
    } catch (e) {
      if (!(e instanceof WriteError) || e.kind !== "schema") throw e;
      const usd = (e as WriteError & { usage?: { usd: number } }).usage?.usd ?? 0;
      if (usd) await store.addSpend(day, usd).catch(() => {});
      out = await write(paper, { fetchImpl: deps.fetchImpl, feedback: `${e.message}. Call write_brief again with every required field.` }); // one retry, then fail
    }
    await store.addSpend(day, out.usage.usd).catch(() => {});
    const { draft, unverified } = validateDraft(out.draft, paper.text);
    const brief: Brief = {
      ...draft, v: 1, key: id, arxivId: id, title: paper.title, source: paper.source, partial: paper.source !== "arxiv-html",
      tables: paper.tables, unverified, model: out.model, generatedAt: now.toISOString(), usage: out.usage, xv: EXTRACT_VERSION,
    };
    await store.put(id, brief).catch(() => {}); // storage is an optimisation; the brief still returns
    await store.addToIndex(brief).catch(() => {}); // feeds /briefs and the home-page live strip
    return { ok: true, brief, cache: CACHE_BRIEF, fresh: true };
  } catch (e) {
    if (e instanceof ExtractError) return { ok: false, status: e.kind === "not_found" ? 404 : 502, cache: CACHE_NONE, error: { kind: e.kind === "not_found" ? "not_found" : "upstream", message: e.message } };
    if (e instanceof WriteError) return { ok: false, status: e.kind === "no_key" ? 503 : 502, cache: CACHE_NONE, error: { kind: e.kind === "no_key" ? "not_configured" : "upstream", message: e.message } };
    throw e;
  }
}

/** Plain text for MCP clients and the model: the Bottom line first, then metrics. */
export function briefText(b: Brief, url: string): string {
  const pct = (m: Brief["metrics"][number]) => (m.baseline ? ` vs ${m.baselineName ?? "baseline"} ${m.baseline}` : "");
  return [
    `${b.title} (arXiv ${b.arxivId})${b.partial ? " — abstract only" : ""}`,
    "",
    `PURPOSE: ${b.purpose}`,
    "",
    "DISCOVERED:",
    ...b.discovered.map((d, i) => `${i + 1}. ${d}`),
    "",
    `DOLLARS: ${b.dollars.summary}`,
    ...b.dollars.math.map((m) => `  ${m}`),
    ...b.dollars.assumptions.map((a) => `  · ${a}`),
    ...(b.metrics.length ? ["", "METRICS:", ...b.metrics.map((m) => `  ${m.label}: ${m.value}${pct(m)} (${m.betterIs} is better)`)] : []),
    ...(b.unverified.length ? ["", `Not found in the paper text, check before quoting: ${b.unverified.join(", ")}`] : []),
    "",
    `Full brief: ${url}`,
  ].join("\n");
}

/** MW.briefs.list — every stored brief, newest first (GET /api/briefs, /briefs, home live strip, briefs_list). */
export async function listBriefs(limit = 500, store: BriefStore = getBriefStore()) {
  const rows = await store.index().catch(() => []);
  return { total: rows.length, briefs: rows.slice(0, Math.max(1, Math.min(limit, 500))) };
}

export { ago } from "./ago";
