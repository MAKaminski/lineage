import { getVercelOidcToken } from "@vercel/oidc";
import { z } from "zod";
import { isPartial } from "./label";
import { BriefDraft, type PaperText } from "./schema";

/**
 * AI.brief.write — the one judgment step (Tier 3: Sonnet, thinking off; chosen by Michael 2026-12-21).
 * Input frozen: PaperText.text (≤ 48K chars). Output frozen: BriefDraft via a forced tool call (schema-validated).
 * The system prompt + tool schema are the stable, cached prefix; only the paper text varies.
 *
 * Route (ADR 0014 B10): Vercel AI Gateway, authenticated by the deployment's own OIDC token — the same identity
 * Blob already uses, so no model key is stored. ANTHROPIC_API_KEY (direct) or AI_GATEWAY_API_KEY override it.
 */

const GATEWAY_URL = "https://ai-gateway.vercel.sh/v1/messages";
const DIRECT_URL = "https://api.anthropic.com/v1/messages";
export const GATEWAY_MODEL = "anthropic/claude-sonnet-5.5";
export const DIRECT_MODEL = "claude-sonnet-5-5";
/** USD per 1M tokens: [input, output, cache read, cache write]. Gateway rates from its live catalog (2026-12-21); direct = docs.claude.com. */
const RATES: Record<string, [number, number, number, number]> = {
  "anthropic/claude-sonnet-5.5": [2, 10, 0.1, 2.5],
  "anthropic/claude-haiku-5.5": [1, 5, 0.1, 1.25],
  "claude-sonnet-5-5": [3, 15, 0.3, 3.75],
  "claude-haiku-5-5": [1, 5, 0.1, 1.25],
};
/** Reserved against the daily cap before a call (12K in + 3K out on Sonnet via the Gateway ≈ $0.054). */
export const RESERVE_USD = 0.1;

type Route = { url: string; headers: Record<string, string>; model: string };
/** Direct key → Gateway key → Gateway via OIDC → none. */
export async function resolveRoute(env: Record<string, string | undefined> = process.env, oidc: () => Promise<string> = getVercelOidcToken): Promise<Route | null> {
  const base = { "content-type": "application/json", "anthropic-version": "2023-06-01" };
  if (env.ANTHROPIC_API_KEY) return { url: DIRECT_URL, headers: { ...base, "x-api-key": env.ANTHROPIC_API_KEY }, model: env.BRIEF_MODEL ?? DIRECT_MODEL };
  const token = env.AI_GATEWAY_API_KEY || (await oidc().catch(() => ""));
  if (token) return { url: GATEWAY_URL, headers: { ...base, authorization: `Bearer ${token}` }, model: env.BRIEF_MODEL ?? GATEWAY_MODEL };
  return null;
}

export const SYSTEM = `You write the Bottom line of a research paper for a business reader who will act on it.
Use only the paper text you are given. Fill the write_brief tool.

Rules:
- purpose: what the authors set out to prove, in plain words. Not a restatement of the title.
- discovered: up to 5 findings, most important first. Each one carries its key number exactly as the paper prints it (same digits, same units). Never round, convert or compute a number in this field.
- verdicts: what the paper determined, as logic, not prose. Each row reads "subject relation object" on its own: "Ridge classifier / better_than / XGBoost", "High depression score / decreases / Sentiment score". One comparison per row, up to 8, most important first. Cover the paper's method against its strongest rival (including when it loses), then the other comparisons and effects it establishes, including null results (no_effect_on). Use better_than / worse_than / equal_to for comparisons and increases / decreases / no_effect_on for effects. Values exactly as printed, or null. Only what the paper's own evidence supports.
- metrics: only numbers printed in the paper (tables included). value = the paper's model; baseline = the strongest competing baseline as printed, or null.
- dollars_summary: one sentence on what the headline result is worth in dollars, as a labeled illustration.
- dollars_math: the worked steps, one line each (e.g. "$1.0B book × 5% loss = $50M").
- dollars_assumptions: every input in dollars_math that is not from the paper (book size, loss rate, review cost, volume), each starting with "Assumed". If the paper has no result that maps to money, say so in dollars_summary and use dollars_math to show what would have to be measured.
- flow: how the method turns its input into its output, 2–8 steps.
- benefits and costs: from the paper only. Costs include compute, data, serving and evidence limits (e.g. retrospective only, no causal test).
- Plain, definitive sentences. No hedging words, no marketing language.`;

/**
 * The tool takes Dollars as three flat fields: live on Sonnet 5.5 (2026-12-21) the nested `dollars` object came back as a
 * plain sentence on 2 of 2 calls. Flat fields are what the model reliably fills; toDraft() rebuilds the nested shape.
 */
const D = BriefDraft.shape.dollars.shape;
export const ToolDraft = BriefDraft.omit({ dollars: true }).extend({ dollars_summary: D.summary, dollars_math: D.math, dollars_assumptions: D.assumptions });
const toDraft = ({ dollars_summary, dollars_math, dollars_assumptions, ...rest }: z.infer<typeof ToolDraft>): BriefDraft =>
  ({ ...rest, dollars: { summary: dollars_summary, math: dollars_math, assumptions: dollars_assumptions } });

const TOOL = {
  name: "write_brief",
  description: "Record the paper's Bottom line and drill-down.",
  input_schema: z.toJSONSchema(ToolDraft, { target: "draft-7" }),
};

export interface WriteResult { draft: BriefDraft; model: string; usage: { input: number; output: number; cacheRead: number; cacheWrite: number; usd: number } }
export class WriteError extends Error {
  constructor(public kind: "no_key" | "upstream" | "schema", msg: string) { super(msg); }
}

export const costUsd = (model: string, u: { input: number; output: number; cacheRead: number; cacheWrite: number }) => {
  const [i, o, r, w] = RATES[model] ?? RATES["claude-sonnet-5-5"]; // unknown model → price at the dearer direct rate
  return (u.input * i + u.cacheWrite * w + u.cacheRead * r + u.output * o) / 1e6;
};

/** Models sometimes send a nested object or array as a JSON string ("dollars": "{...}"); parse those back before validating. */
export function unstring(v: unknown): unknown {
  const parse = (x: unknown) => {
    if (typeof x !== "string") return x;
    const t = x.trim();
    if (!/^[[{]/.test(t)) return x;
    try { return JSON.parse(t); } catch { return x; }
  };
  const top = parse(v);
  if (!top || typeof top !== "object" || Array.isArray(top)) return top;
  return Object.fromEntries(Object.entries(top).map(([k, x]) => [k, parse(x)]));
}

export async function writeBrief(p: PaperText, opts: { fetchImpl?: typeof fetch; route?: Route | null; feedback?: string; timeoutMs?: number } = {}): Promise<WriteResult> {
  const route = opts.route !== undefined ? opts.route : await resolveRoute();
  if (!route) throw new WriteError("no_key", "Briefs are not configured on this deployment (no AI Gateway or model access).");
  const model = route.model;
  const user = `${p.arxivId ? `arXiv ${p.arxivId}` : `Source: ${p.sourceName}`}${isPartial(p.source) ? " (abstract only: no full text was available)" : ""}\n\n${p.text}${opts.feedback ? `\n\nFIX: ${opts.feedback}` : ""}`;
  const res = await (opts.fetchImpl ?? fetch)(route.url, {
    method: "POST",
    headers: route.headers,
    body: JSON.stringify({
      model,
      max_tokens: 5000,
      system: [{ type: "text", text: SYSTEM, cache_control: { type: "ephemeral" } }],
      tools: [TOOL],
      tool_choice: { type: "tool", name: TOOL.name },
      messages: [{ role: "user", content: user }],
    }),
    signal: AbortSignal.timeout(opts.timeoutMs ?? 50_000),
  }).catch((e: unknown) => { throw new WriteError("upstream", `The model did not answer (${String(e).slice(0, 80)}).`); });
  if (!res.ok) throw new WriteError("upstream", `The model answered ${res.status}.`);
  const body = (await res.json()) as { content?: { type: string; name?: string; input?: unknown }[]; usage?: Record<string, number> };
  const u = body.usage ?? {};
  const usage = { input: u.input_tokens ?? 0, output: u.output_tokens ?? 0, cacheRead: u.cache_read_input_tokens ?? 0, cacheWrite: u.cache_creation_input_tokens ?? 0, usd: 0 };
  usage.usd = Math.round(costUsd(model, usage) * 1e5) / 1e5;
  const call = body.content?.find((c) => c.type === "tool_use" && c.name === TOOL.name);
  const parsed = ToolDraft.safeParse(unstring(call?.input));
  if (!parsed.success) throw Object.assign(new WriteError("schema", `The model's brief did not match the schema: ${parsed.error.issues[0] ? `${parsed.error.issues[0].path.join(".") || "input"}: ${parsed.error.issues[0].message}` : "no tool call"}`), { usage });
  return { draft: toDraft(parsed.data), model, usage };
}
