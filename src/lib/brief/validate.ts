import type { BriefDraft, Verdict } from "./schema";

/**
 * MW.brief.validate — rule step (Tier 0, $0). The guard around the judgment step:
 * every number the model states as a finding (purpose, discovered, metric values) must be printed in the paper text it was given.
 *   - metric rows whose value is not in the paper are dropped (bars must be real)
 *   - verdicts with an unprinted number, or whose numbers contradict their "better than", are dropped
 *   - other unmatched numbers are kept but listed in `unverified`, which the UI flags
 * Dollars is exempt: it is arithmetic on paper numbers + labeled assumptions, and is shown with its math.
 */

const NUM = /\d[\d,]*(?:\.\d+)?|\.\d+/g;
/** "1,886.7" → "1886.7", "0.90" → "0.9", ".136" → "0.136" */
export const canon = (s: string) => {
  const n = Number(s.replace(/,/g, ""));
  return Number.isFinite(n) ? String(n) : s;
};
export const numbersIn = (text: string) => new Set((text.match(NUM) ?? []).map(canon));

/** Small integers (counts, steps, "top 5") are not checked. */
const trivial = (c: string) => /^\d+$/.test(c) && Number(c) <= 12;

const firstNum = (t: string | null) => { const m = t?.replace(/[−–](?=\d)/g, "-").match(/-?(?:\d[\d,]*(?:\.\d+)?|\.\d+)/); return m ? Number(m[0].replace(/,/g, "")) : null; };
/** "A better than B" with A 0.79, B 0.85 and higher-is-better is wrong, whatever the prose says. */
function contradicts(v: Verdict): boolean {
  const [a, b] = [firstNum(v.subjectValue), firstNum(v.objectValue)];
  if (a === null || b === null || !v.betterIs || (v.relation !== "better_than" && v.relation !== "worse_than")) return false;
  const ahead = v.betterIs === "higher" ? a - b : b - a;
  return v.relation === "better_than" ? ahead <= 0 : ahead >= 0;
}

export function validateDraft(draft: BriefDraft, source: string): { draft: BriefDraft; unverified: string[] } {
  const have = numbersIn(source);
  const missing = (t: string) => [...(t.match(NUM) ?? [])].map(canon).filter((c) => !trivial(c) && !have.has(c));
  const metrics = draft.metrics
    .filter((m) => have.has(canon(String(m.value))))
    .map((m) => (m.baseline !== null && !have.has(canon(String(m.baseline))) ? { ...m, baseline: null, baselineName: null } : m));
  const unverified = [...new Set([draft.purpose, ...draft.discovered].flatMap(missing))];
  for (const m of draft.metrics) if (!metrics.includes(m) && !metrics.some((k) => k.label === m.label)) unverified.push(`${m.label}: ${m.value} (dropped from charts)`);
  const verdicts = draft.verdicts.filter((v) => {
    const why = [v.subjectValue, v.objectValue].some((x) => x && missing(x).length) ? "number not in the paper" : contradicts(v) ? "numbers say otherwise" : null;
    if (why) unverified.push(`${v.subject} ${v.relation.replace(/_/g, " ")} ${v.object} (dropped: ${why})`);
    return !why;
  });
  return { draft: { ...draft, metrics, verdicts }, unverified };
}
