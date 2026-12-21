import { z } from "zod";
import { BriefDraft, type PaperText } from "./schema";

/**
 * AI.brief.write — the one judgment step (Tier 3: Sonnet, thinking off; chosen by Michael 2026-12-21).
 * Input frozen: PaperText.text (≤ 48K chars). Output frozen: BriefDraft via a forced tool call (schema-validated).
 * The system prompt + tool schema are the stable, cached prefix; only the paper text varies.
 */

export const BRIEF_MODEL = process.env.BRIEF_MODEL ?? "claude-sonnet-5-5";
/** USD per 1M tokens (in, out). Verify at docs.claude.com/pricing before changing the model. */
const RATES: Record<string, [number, number]> = { "claude-sonnet-5-5": [3, 15], "claude-haiku-5-5": [1, 5], "claude-opus-5-5": [5, 25] };
/** Reserved against the daily cap before a call (12K in + 3K out on Sonnet ≈ $0.081). */
export const RESERVE_USD = 0.1;

export const SYSTEM = `You write the Bottom line of a research paper for a business reader who will act on it.
Use only the paper text you are given. Fill the write_brief tool.

Rules:
- purpose: what the authors set out to prove, in plain words. Not a restatement of the title.
- discovered: up to 5 findings, most important first. Each one carries its key number exactly as the paper prints it (same digits, same units). Never round, convert or compute a number in this field.
- metrics: only numbers printed in the paper (tables included). value = the paper's model; baseline = the strongest competing baseline as printed, or null.
- dollars: translate the headline result into dollars as a labeled illustration. Show every step in math. Any input that is not from the paper (book size, loss rate, review cost, volume) is an assumption and must be listed in assumptions with the word "Assumed". If the paper has no result that maps to money, say so in summary and use math to show what would have to be measured.
- flow: how the method turns its input into its output, 2–8 steps.
- benefits and costs: from the paper only. Costs include compute, data, serving and evidence limits (e.g. retrospective only, no causal test).
- Plain, definitive sentences. No hedging words, no marketing language.`;

const TOOL = {
  name: "write_brief",
  description: "Record the paper's Bottom line and drill-down.",
  input_schema: z.toJSONSchema(BriefDraft, { target: "draft-7" }),
};

export interface WriteResult { draft: BriefDraft; model: string; usage: { input: number; output: number; cacheRead: number; cacheWrite: number; usd: number } }
export class WriteError extends Error {
  constructor(public kind: "no_key" | "upstream" | "schema", msg: string) { super(msg); }
}

export const costUsd = (model: string, u: { input: number; output: number; cacheRead: number; cacheWrite: number }) => {
  const [i, o] = RATES[model] ?? RATES["claude-sonnet-5-5"];
  return (u.input * i + u.cacheWrite * i * 1.25 + u.cacheRead * i * 0.1 + u.output * o) / 1e6;
};

export async function writeBrief(p: PaperText, opts: { fetchImpl?: typeof fetch; apiKey?: string; model?: string; feedback?: string } = {}): Promise<WriteResult> {
  const key = opts.apiKey ?? process.env.ANTHROPIC_API_KEY;
  if (!key) throw new WriteError("no_key", "Briefs are not configured on this deployment (no ANTHROPIC_API_KEY).");
  const model = opts.model ?? BRIEF_MODEL;
  const user = `arXiv ${p.arxivId}${p.source === "arxiv-abstract" ? " (abstract only: no full text was available)" : ""}\n\n${p.text}${opts.feedback ? `\n\nFIX: ${opts.feedback}` : ""}`;
  const res = await (opts.fetchImpl ?? fetch)("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01" },
    body: JSON.stringify({
      model,
      max_tokens: 4000,
      system: [{ type: "text", text: SYSTEM, cache_control: { type: "ephemeral" } }],
      tools: [TOOL],
      tool_choice: { type: "tool", name: TOOL.name },
      messages: [{ role: "user", content: user }],
    }),
    signal: AbortSignal.timeout(50_000),
  }).catch((e: unknown) => { throw new WriteError("upstream", `The model did not answer (${String(e).slice(0, 80)}).`); });
  if (!res.ok) throw new WriteError("upstream", `The model answered ${res.status}.`);
  const body = (await res.json()) as { content?: { type: string; name?: string; input?: unknown }[]; usage?: Record<string, number> };
  const u = body.usage ?? {};
  const usage = { input: u.input_tokens ?? 0, output: u.output_tokens ?? 0, cacheRead: u.cache_read_input_tokens ?? 0, cacheWrite: u.cache_creation_input_tokens ?? 0, usd: 0 };
  usage.usd = Math.round(costUsd(model, usage) * 1e5) / 1e5;
  const call = body.content?.find((c) => c.type === "tool_use" && c.name === TOOL.name);
  const parsed = BriefDraft.safeParse(call?.input);
  if (!parsed.success) throw Object.assign(new WriteError("schema", `The model's brief did not match the schema: ${parsed.error.issues[0]?.message ?? "no tool call"}`), { usage });
  return { draft: parsed.data, model, usage };
}
