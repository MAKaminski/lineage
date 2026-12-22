import { parsePaper } from "../parse";
import { EXTRACT_VERSION, ExtractError, extractPaper } from "./extract";
import { isPartial, RELATION, verdictEvidence } from "./label";
import type { Brief, PaperText } from "./schema";
import { extractOpenPaper, resolveOpenPaper, type OpenPaper } from "./sources";
import { getBriefStore, type BriefStore } from "./store";
import { validateDraft } from "./validate";
import { RESERVE_USD, WriteError, writeBrief, type WriteResult } from "./write";

/**
 * MW.brief.serve — GET /api/brief/[id] and the paper_brief MCP tool.
 * Order (same as MW.graph.build): store → budget check → extract → write → validate → save → respond.
 * A stored brief is served forever at $0; only a paper's first lookup spends.
 */

export const CACHE_BRIEF = "public, s-maxage=2592000, stale-while-revalidate=2592000"; // 30 d: a stored brief never changes
const CACHE_MIN = "public, s-maxage=60"; // a rewrite is on its way
const CACHE_DAY = "public, s-maxage=86400";
const REWRITE_TIMEOUT_MS = 90_000; // nobody is waiting; the route allows 120 s
const RETRY_TEXT_MS = 24 * 3600_000;
const CACHE_NONE = "no-store";
export const dailyCapUsd = (env = process.env) => Number(env.BRIEF_DAILY_USD ?? 1);
export const utcDay = (d = new Date()) => d.toISOString().slice(0, 10);
const secondsToUtcMidnight = (d = new Date()) => Math.ceil((Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1) - d.getTime()) / 1000);

export type BriefError = { kind: "bad_id" | "no_text" | "not_found" | "budget" | "not_configured" | "upstream"; message: string; retryAfter?: number };
export type BriefResult = { ok: true; brief: Brief; cache: string; fresh: boolean } | { ok: false; status: number; error: BriefError; cache: string };

export interface BriefDeps {
  store?: BriefStore;
  fetchImpl?: typeof fetch;
  write?: typeof writeBrief;
  capUsd?: number;
  timeoutMs?: number;
  now?: Date;
  /** Runs work after the response is sent (next/server `after`). Without it, old briefs are served as they are. */
  later?: (work: () => Promise<unknown>) => void;
}

const inflight = new Map<string, Promise<BriefResult>>();

export async function serveBrief(raw: string, deps: BriefDeps = {}): Promise<BriefResult> {
  const ref = parsePaper(raw);
  if (!ref.ok) return { ok: false, status: 400, cache: CACHE_NONE, error: { kind: "bad_id", message: ref.error } };
  const store = deps.store ?? getBriefStore();
  if (ref.kind === "arxiv") return serveArxiv(ref.id, store, deps);

  // Not (known to be) on arXiv (ADR 0016). A stored brief needs no lookup; otherwise Semantic Scholar says which paper this is.
  const now = (deps.now ?? new Date()).getTime();
  const reread = async () => {
    const p = await resolveOpenPaper(ref, deps.fetchImpl ?? fetch);
    return p.arxivId ? extractPaper(p.arxivId, deps.fetchImpl ?? fetch) : extractOpenPaper(p, deps.fetchImpl ?? fetch);
  };
  const done = (b: Brief): BriefResult => !b.verdicts && deps.later ? rewriteLater(b, b.key, reread, store, deps) : ({ ok: true, brief: b, cache: b.retryText ? CACHE_DAY : CACHE_BRIEF, fresh: false });
  const due = (b: Brief) => !!b.retryText && now - Date.parse(b.generatedAt) > RETRY_TEXT_MS;
  let stored = await store.get(ref.key).catch(() => null);
  if (stored && !due(stored)) return done(stored);
  let paper: OpenPaper;
  try {
    paper = await resolveOpenPaper(ref, deps.fetchImpl ?? fetch);
  } catch (e) {
    if (stored) return done(stored);
    if (e instanceof ExtractError) return extractFail(e);
    throw e;
  }
  if (paper.arxivId) return serveArxiv(paper.arxivId, store, deps);
  // The same paper may be stored under its other key: by S2 id, or by DOI from before S2 indexed it.
  for (const k of [paper.key, ...(paper.doi ? [`doi:${paper.doi}`] : [])]) if (!stored && k !== ref.key) stored = await store.get(k).catch(() => null);
  if (stored && !due(stored)) return done(stored);
  const fallback = stored;
  const r = await once(paper.key, async () => {
    if (!fallback) return generate(paper.key, () => extractOpenPaper(paper, deps.fetchImpl ?? fetch), store, deps);
    const text = await extractOpenPaper(paper, deps.fetchImpl ?? fetch).catch(() => null);
    return text && !isPartial(text.source) ? generate(paper.key, async () => text, store, deps) : done(fallback); // only full text is worth a second call
  });
  return !r.ok && fallback ? done(fallback) : r;
}

/**
 * ADR 0017: a brief from before verdicts is served as it is, then rewritten once after the response (one model call, same daily cap).
 * It keeps its date, so /briefs and the live strip don't report old papers as just briefed.
 */
function rewriteLater(old: Brief, key: string, read: () => Promise<PaperText>, store: BriefStore, deps: BriefDeps): BriefResult {
  const t0 = performance.now();
  const log = (o: Record<string, unknown>) => console.log(JSON.stringify({ event: "brief_rewrite", key, ms: Math.round(performance.now() - t0), ...o }));
  const work = async (): Promise<BriefResult> => {
    const latest = await store.get(key, { latest: true }).catch(() => null);
    if (latest?.verdicts) return { ok: true, brief: latest, cache: CACHE_BRIEF, fresh: false }; // already rewritten: this view read an old copy
    return generate(key, async () => {
      const text = await read();
      if (isPartial(text.source) && !old.partial) throw new ExtractError("upstream", "Only the abstract answered; the full-text brief stays.");
      return text;
    }, store, { ...deps, timeoutMs: REWRITE_TIMEOUT_MS }, old.generatedAt);
  };
  deps.later!(() => once(key, work).then(
    (r) => log(r.ok ? { ok: true, paid: r.fresh, usd: r.fresh ? r.brief.usage.usd : 0, verdicts: r.brief.verdicts?.length, dropped: r.brief.unverified.length } : { ok: false, ...r.error }),
    (e: unknown) => log({ ok: false, message: String(e) }),
  ));
  return { ok: true, brief: old, cache: CACHE_MIN, fresh: false };
}

/** Two tabs on a brand-new paper pay once. */
function once(key: string, run: () => Promise<BriefResult>): Promise<BriefResult> {
  const running = inflight.get(key);
  if (running) return running;
  const p = run().finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}

const extractFail = (e: ExtractError): BriefResult => {
  const [status, kind, cache] = ({ not_found: [404, "not_found", CACHE_NONE], no_text: [422, "no_text", CACHE_DAY], upstream: [502, "upstream", CACHE_NONE] } as const)[e.kind];
  return { ok: false, status, cache, error: { kind, message: e.message } };
};

async function serveArxiv(id: string, store: BriefStore, deps: BriefDeps): Promise<BriefResult> {
  const stored = await store.get(id).catch(() => null);
  if (stored && !stored.verdicts && deps.later) return rewriteLater(stored, id, () => extractPaper(id, deps.fetchImpl ?? fetch), store, deps);
  if (stored && (stored.xv ?? 1) >= EXTRACT_VERSION) return { ok: true, brief: stored, cache: CACHE_BRIEF, fresh: false };
  if (stored) {
    // Rule-owned fields changed (e.g. TeX cleanup in tables): re-parse them from arXiv for $0, keep the model's text.
    const paper = await extractPaper(id, deps.fetchImpl ?? fetch).catch(() => null);
    if (!paper) return { ok: true, brief: stored, cache: "public, s-maxage=3600", fresh: false };
    const upgraded: Brief = { ...stored, tables: paper.tables, xv: EXTRACT_VERSION };
    await store.put(id, upgraded).catch(() => {});
    return { ok: true, brief: upgraded, cache: CACHE_BRIEF, fresh: false };
  }
  return once(id, () => generate(id, () => extractPaper(id, deps.fetchImpl ?? fetch), store, deps));
}

async function generate(key: string, read: () => Promise<PaperText>, store: BriefStore, deps: BriefDeps, generatedAt?: string): Promise<BriefResult> {
  const now = deps.now ?? new Date();
  const day = utcDay(now);
  const e = process.env;
  if (!deps.write && !e.ANTHROPIC_API_KEY && !e.AI_GATEWAY_API_KEY && !e.VERCEL_OIDC_TOKEN && !e.VERCEL) return { ok: false, status: 503, cache: CACHE_NONE, error: { kind: "not_configured", message: "Briefs are not configured on this deployment (no AI Gateway or model access)." } }; // before fetching the paper for nothing
  const cap = deps.capUsd ?? dailyCapUsd();
  const spent = await store.spend(day).catch(() => ({ usd: 0, n: 0 }));
  if (spent.usd + RESERVE_USD > cap) {
    const retryAfter = secondsToUtcMidnight(now);
    return { ok: false, status: 429, cache: CACHE_NONE, error: { kind: "budget", retryAfter, message: `Today's budget for new briefs ($${cap.toFixed(2)}, ${spent.n} papers) is used up. Briefs already written still open; new ones resume at 00:00 UTC.` } };
  }
  try {
    const paper = await read();
    const write = deps.write ?? writeBrief;
    let out: WriteResult;
    try {
      out = await write(paper, { fetchImpl: deps.fetchImpl, timeoutMs: deps.timeoutMs });
    } catch (e) {
      if (!(e instanceof WriteError) || e.kind !== "schema") throw e;
      const usd = (e as WriteError & { usage?: { usd: number } }).usage?.usd ?? 0;
      if (usd) await store.addSpend(day, usd).catch(() => {});
      out = await write(paper, { fetchImpl: deps.fetchImpl, timeoutMs: deps.timeoutMs, feedback: `${e.message}. Call write_brief again with every required field.` }); // one retry, then fail
    }
    await store.addSpend(day, out.usage.usd).catch(() => {});
    const { draft, unverified } = validateDraft(out.draft, paper.text);
    const brief: Brief = {
      ...draft, v: 1, key, arxivId: paper.arxivId, title: paper.title, source: paper.source, partial: isPartial(paper.source),
      ...(paper.sourceName ? { sourceName: paper.sourceName } : {}), ...(paper.retryText ? { retryText: true } : {}),
      tables: paper.tables, unverified, model: out.model, generatedAt: generatedAt ?? now.toISOString(), usage: out.usage, xv: EXTRACT_VERSION,
    };
    await store.put(key, brief).catch(() => {}); // storage is an optimisation; the brief still returns
    await store.addToIndex(brief).catch(() => {}); // feeds /briefs and the home-page live strip
    return { ok: true, brief, cache: brief.retryText ? CACHE_DAY : CACHE_BRIEF, fresh: true };
  } catch (e) {
    if (e instanceof ExtractError) return extractFail(e);
    if (e instanceof WriteError) return { ok: false, status: e.kind === "no_key" ? 503 : 502, cache: CACHE_NONE, error: { kind: e.kind === "no_key" ? "not_configured" : "upstream", message: e.message } };
    throw e;
  }
}

/** Plain text for MCP clients and the model: the Bottom line first, then metrics. */
export function briefText(b: Brief, url: string): string {
  const pct = (m: Brief["metrics"][number]) => (m.baseline ? ` vs ${m.baselineName ?? "baseline"} ${m.baseline}` : "");
  return [
    `${b.title} (${b.arxivId ? `arXiv ${b.arxivId}` : [b.sourceName, b.key.startsWith("doi:") ? b.key : null].filter(Boolean).join(" · ")})${b.partial ? " — abstract only" : ""}`,
    "",
    `PURPOSE: ${b.purpose}`,
    "",
    "DISCOVERED:",
    ...b.discovered.map((d, i) => `${i + 1}. ${d}`),
    ...(b.verdicts?.length ? ["", "DETERMINED:", ...b.verdicts.map((v, i) => { const e = verdictEvidence(v); return `${i + 1}. ${v.subject} — ${RELATION[v.relation].text} — ${v.object}${e ? ` (${e})` : ""}`; })] : []),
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
