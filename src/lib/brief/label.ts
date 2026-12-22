import type { Brief, Verdict } from "./schema";

/** Kept out of schema.ts so the client bundle does not pull in zod. */
export const isPartial = (source: Brief["source"]) => source === "arxiv-abstract" || source === "abstract";
/** "medRxiv full text", "arXiv abstract" … */
export const sourceLabel = (b: Pick<Brief, "source" | "sourceName">) => `${b.sourceName ?? "arXiv"} ${isPartial(b.source) ? "abstract" : "full text"}`;

export const RELATION: Record<Verdict["relation"], { text: string; tone: "up" | "down" | "flat" }> = {
  better_than: { text: "better than", tone: "up" },
  equal_to: { text: "equal to", tone: "flat" },
  worse_than: { text: "worse than", tone: "down" },
  // "linked to", not "causes": many of these findings are correlations, and higher or lower is not good or bad by itself
  increases: { text: "linked to higher", tone: "flat" },
  decreases: { text: "linked to lower", tone: "flat" },
  no_effect_on: { text: "not linked to", tone: "flat" },
};
/** "F1: 0.79 vs 0.85 · text only" */
export const verdictEvidence = (v: Verdict) => {
  const nums = [v.subjectValue, v.objectValue].filter(Boolean).join(" vs ");
  return [[v.measure, nums].filter(Boolean).join(": "), v.when].filter(Boolean).join(" · ");
};
