/**
 * Envelope pass (Tier 0): cold + warm /api/graph timings on 10 non-seed papers against a deployment.
 *   pnpm measure [baseUrl]
 * Cold = first request (CDN MISS → function → Semantic Scholar). Warm = immediate repeat (expect CDN HIT).
 */
const BASE = (process.argv[2] ?? process.env.LINEAGE_API ?? "https://lineage-graph.vercel.app").replace(/\/$/, "");
const PAPERS = ["2310.06825", "2302.13971", "2203.02155", "2201.11903", "2307.09288", "1810.04805", "2005.14165", "2112.10752", "2010.11929", "2305.18290"];

const p = (xs: number[], q: number) => { const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.ceil(q * s.length) - 1)]; };

async function hit(id: string) {
  const t0 = performance.now();
  const r = await fetch(`${BASE}/api/graph/${id}`, { headers: { "cache-control": "no-cache" } });
  const body = await r.text();
  return { ms: Math.round(performance.now() - t0), status: r.status, cache: r.headers.get("x-vercel-cache") ?? "-", bytes: body.length };
}

const rows: { id: string; cold: Awaited<ReturnType<typeof hit>>; warm: Awaited<ReturnType<typeof hit>> }[] = [];
for (const id of PAPERS) {
  const cold = await hit(id);
  const warm = await hit(id);
  rows.push({ id, cold, warm });
  console.log(`${id}  cold ${String(cold.ms).padStart(5)} ms ${cold.status} ${cold.cache.padEnd(5)}  warm ${String(warm.ms).padStart(4)} ms ${warm.status} ${warm.cache}  ${(cold.bytes / 1024).toFixed(0)} KB`);
}
const ok = rows.filter((r) => r.cold.status === 200);
const cold = ok.filter((r) => r.cold.cache !== "HIT").map((r) => r.cold.ms);
const warm = rows.filter((r) => r.warm.status === 200).map((r) => r.warm.ms);
console.log(JSON.stringify({
  date: new Date().toISOString().slice(0, 10), base: BASE, n: rows.length,
  cold_ok: `${ok.length}/${rows.length}`, statuses: rows.map((r) => r.cold.status),
  cold_p50_ms: cold.length ? p(cold, 0.5) : null, cold_p95_ms: cold.length ? p(cold, 0.95) : null,
  warm_p50_ms: warm.length ? p(warm, 0.5) : null, warm_p95_ms: warm.length ? p(warm, 0.95) : null,
  warm_hit_rate: `${rows.filter((r) => r.warm.cache === "HIT").length}/${rows.length}`,
}));

export {};
