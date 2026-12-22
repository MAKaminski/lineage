import { z } from "zod";

/**
 * The Brief (ADR 0014): what a paper set out to prove, what it found, and what that is worth in dollars.
 * Two halves with different owners:
 *   - BriefDraft: written by the model (AI.brief.write), the judgment step. Its JSON Schema is the tool input.
 *   - Brief: the stored record = draft + rule-owned fields (tables copied verbatim from the paper, validator flags, usage).
 */

const s = (max: number) => z.string().min(1).max(max);

export const BriefDraft = z.object({
  purpose: s(600).describe("One or two plain sentences: what the authors set out to prove. No jargon a business reader would not know."),
  discovered: z.array(s(400)).min(1).max(5).describe("Numbered findings, most important first. Each one states its key number exactly as the paper prints it."),
  dollars: z.object({
    summary: s(400).describe("One sentence: what the headline result is worth in dollars, as a labeled illustration."),
    math: z.array(s(200)).min(1).max(8).describe("Worked lines, e.g. '$1.0B book × 5% loss = $50M'. Every input is either a number from the paper or an assumption listed below."),
    assumptions: z.array(s(200)).min(1).max(6).describe("Every number in the math that is NOT from the paper, e.g. 'Assumed: $1.0B approved balances'."),
  }),
  metrics: z.array(z.object({
    label: s(80).describe("Metric and task, e.g. 'Fraud PR-AUC'"),
    value: z.number().describe("The paper's model, exactly as printed"),
    baseline: z.number().nullable().describe("Best competing baseline as printed, or null"),
    baselineName: z.string().max(60).nullable(),
    betterIs: z.enum(["higher", "lower"]),
  })).max(12).describe("Headline metrics for bar charts. Values must be printed in the paper."),
  flow: z.array(z.object({ step: s(40), detail: s(200) })).min(2).max(8).describe("How the method turns input into output, in order."),
  benefits: z.array(s(240)).max(6),
  costs: z.array(s(240)).max(6).describe("Compute, data, deployment and evidence costs or limits the paper states."),
});
export type BriefDraft = z.infer<typeof BriefDraft>;

export const BriefTable = z.object({ caption: z.string(), rows: z.array(z.array(z.string())) });
export type BriefTable = z.infer<typeof BriefTable>;

export const Brief = BriefDraft.extend({
  v: z.literal(1),
  key: z.string(),
  /** null for papers that are not on arXiv (ADR 0016) */
  arxivId: z.string().nullable(),
  title: z.string(),
  /** full-text / abstract = read from `sourceName` instead of arXiv (ADR 0016) */
  source: z.enum(["arxiv-html", "arxiv-abstract", "full-text", "abstract"]),
  sourceName: z.string().optional(),
  /** Full text exists but its host refused it this time: the paper is re-read a day later instead of staying abstract-only */
  retryText: z.boolean().optional(),
  /** true when only the abstract was readable: findings are thinner and there are no tables */
  partial: z.boolean(),
  /** Tables parsed from the paper's HTML by rules (never by the model) */
  tables: z.array(BriefTable),
  /** Numbers in purpose/discovered/metrics the validator could not find in the paper text */
  unverified: z.array(z.string()),
  model: z.string(),
  generatedAt: z.string(),
  /** Version of the rule-owned fields (tables). A stored brief below EXTRACT_VERSION gets them re-parsed for $0 (no model call). */
  xv: z.number().optional(),
  usage: z.object({ input: z.number(), output: z.number(), cacheRead: z.number(), cacheWrite: z.number(), usd: z.number() }),
});
export type Brief = z.infer<typeof Brief>;

/** One row of briefs/index.json: what /briefs, the home-page live strip and briefs_list show. */
export const BriefIndexEntry = z.object({ key: z.string(), title: z.string(), purpose: z.string(), generatedAt: z.string(), partial: z.boolean() });
export type BriefIndexEntry = z.infer<typeof BriefIndexEntry>;
export const indexEntry = (b: Brief): BriefIndexEntry => ({ key: b.key, title: b.title, purpose: b.purpose.length > 240 ? `${b.purpose.slice(0, 237)}…` : b.purpose, generatedAt: b.generatedAt, partial: b.partial });

/** What the extractor hands the model and the validator. */
export interface PaperText {
  arxivId: string | null;
  title: string;
  source: Brief["source"];
  sourceName?: string;
  retryText?: boolean;
  /** Prompt body: abstract + prioritized sections + tables as text, capped */
  text: string;
  tables: BriefTable[];
}
