/** One-off P1 probe: build a paper live (keyless OK) and print timing + shape. Raw saved locally (gitignored). */
import { writeFileSync, mkdirSync } from "node:fs";
import { fetchBundle } from "../src/lib/build";
import { buildGraph } from "../src/lib/graph";
import { REQUEST_POLICY, SEED_POLICY } from "../src/lib/s2";
const id = process.argv[2] ?? "2310.06825";
const policy = process.argv.includes("--request") ? REQUEST_POLICY : SEED_POLICY;
const t0 = performance.now();
const { raw, s2 } = await fetchBundle(id, policy);
const e2e = Math.round(performance.now() - t0);
const g = buildGraph(raw, id, { source: "live", s2Calls: s2.calls });
mkdirSync("fixtures/s2", { recursive: true });
writeFileSync(`fixtures/s2/live-${id.replace("/", "_")}.json`, JSON.stringify(raw));
console.log(JSON.stringify({ id, title: g.head.title, e2e_ms: e2e, s2_calls: s2.calls, s2_retries: s2.retries, s2_ms: Math.round(s2.ms), trace: s2.trace, refs: g.stats.refs, resolved: g.stats.resolved, refEdges: raw.refEdges?.length ?? null, cross: g.stats.crossCitations, branches: g.branches.map((b) => b.name), mode: g.meta.branchMode, key: !!process.env.S2_API_KEY }));
