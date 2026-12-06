/**
 * Records OpenAlex title-search responses for the 26 golden detached rows (6 real, 20 junk) of the 5 seed
 * fixtures, so the MW.ref.recover accept test replays them offline (issue #10, OPP-2.3.E1).
 * Run: pnpm tsx scripts/recover-record.ts   (every query a row could send, keyless OK)
 */
import { readFileSync, writeFileSync } from "node:fs";
import { oaClient } from "../src/lib/openalex";
import { searchQueries } from "../src/lib/recover";

const SEEDS = ["1706.03762", "2005.11401", "2106.09685", "2202.05262", "2605.15156"];
const FIELDS = "id,ids,title,display_name,publication_year,cited_by_count,authorships,referenced_works,locations";
const out: Record<string, unknown[]> = {};
const oa = oaClient();
for (const id of SEEDS) {
  const refs = JSON.parse(readFileSync(`fixtures/min/${id}.json`, "utf8")).references as { citedPaper?: { paperId?: string | null; title?: string | null } }[];
  for (const r of refs) {
    const t = r.citedPaper?.title;
    if (r.citedPaper?.paperId || !t) continue;
    for (const q of searchQueries(t)) {
      if (!q || q in out) continue;
      out[q] = (await oa.search(q, FIELDS)).map((w) => ({ ...w, referenced_works: (w.referenced_works ?? []).slice(0, 5) }));
    }
  }
}
writeFileSync("fixtures/oa-recover/search.json", JSON.stringify(out, null, 1) + "\n");
console.error(`recorded ${Object.keys(out).length} queries, ${oa.stats.calls} calls, ${Math.round(oa.stats.ms)} ms`);
