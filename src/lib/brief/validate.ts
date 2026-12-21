import type { BriefDraft } from "./schema";

/**
 * MW.brief.validate — rule step (Tier 0, $0). The guard around the judgment step:
 * every number the model states as a finding (purpose, discovered, metric values) must be printed in the paper text it was given.
 *   - metric rows whose value is not in the paper are dropped (bars must be real)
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

export function validateDraft(draft: BriefDraft, source: string): { draft: BriefDraft; unverified: string[] } {
  const have = numbersIn(source);
  const missing = (t: string) => [...(t.match(NUM) ?? [])].map(canon).filter((c) => !trivial(c) && !have.has(c));
  const metrics = draft.metrics
    .filter((m) => have.has(canon(String(m.value))))
    .map((m) => (m.baseline !== null && !have.has(canon(String(m.baseline))) ? { ...m, baseline: null, baselineName: null } : m));
  const unverified = [...new Set([draft.purpose, ...draft.discovered].flatMap(missing))];
  for (const m of draft.metrics) if (!metrics.includes(m) && !metrics.some((k) => k.label === m.label)) unverified.push(`${m.label}: ${m.value} (dropped from charts)`);
  return { draft: { ...draft, metrics }, unverified };
}
