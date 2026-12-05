/**
 * MW.ref.classify (issue #10, OPP-2.2) — Tier 0 rule, no model.
 *
 * Semantic Scholar's reference parser sometimes emits rows that are not citations at all: NeurIPS checklist
 * lines ("c) Did you report error bars…"), figure text ("ROME: The Eiffel Tower is…"), sentence fragments
 * ("2021), rather than zsRE") and single tokens ("DeepMind"). They arrive unresolved and with no authors.
 *
 * A row is "not a citation" when it is unresolved AND has no authors AND any of:
 *   1. it starts with a lowercase letter, a digit, ")" or a list marker like "c)"
 *   2. it is a single token
 *   3. it contains checklist / figure text: "Did you", "Figure 12"
 *   4. it reads like a sentence: a lowercase is/are/was/were/he/she/his/her/you, or "We" + a lowercase word,
 *      or an in-text citation ("et al.")
 *
 * Golden set: the 26 detached rows of the 5 seeds (src/lib/classify.test.ts): 20/20 junk caught, 0/6 real dropped.
 * If the miss rate on new papers passes 10%, add patterns here, not a model.
 */
export type RefKind = "citation" | "notCitation";

const SENTENCE = /\b(is|are|was|were|he|she|his|her|you)\b|(^|\s)We\s+[a-z]|\bet al\.|\bDid you\b|\bFigure\s+\d/;

export function classifyRef(title: string | null | undefined, opts: { resolved: boolean; authorCount: number }): RefKind {
  if (opts.resolved || opts.authorCount > 0) return "citation";
  const t = (title ?? "").trim();
  if (!t) return "notCitation";
  if (/^([a-z0-9)]|[a-z]\)\s)/.test(t)) return "notCitation";
  if (t.split(/\s+/).length <= 1) return "notCitation";
  if (SENTENCE.test(t)) return "notCitation";
  return "citation";
}
