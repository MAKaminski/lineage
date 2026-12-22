import { get, list, put } from "@vercel/blob";
import { z } from "zod";
import { Brief, BriefIndexEntry, indexEntry } from "./schema";

/**
 * BE.brief.store — same pattern as BE.bundle.store (ADR 0002): private Vercel Blob, one object per paper, kept forever.
 *   briefs/v1/{arxivId}.json   the Brief (written once; a model call is the expensive part)
 *   briefs/spend/{YYYY-MM-DD}.json   { usd, n } — the daily spend ledger read by MW.brief.budget
 *   briefs/index.json   BriefIndexEntry[] — one row per brief, newest first (BE.briefs.index); rebuilt from briefs/v1/ if missing
 * Off (no Blob connected) means no cache and no ledger: briefs still generate, the cap is then per-process only.
 */
export interface Spend { usd: number; n: number }
export interface BriefStore {
  readonly name: "blob" | "memory" | "off";
  /** latest = read past the CDN copy, which can be about a minute old after an overwrite. */
  get(key: string, opts?: { latest?: boolean }): Promise<Brief | null>;
  put(key: string, b: Brief): Promise<void>;
  spend(day: string): Promise<Spend>;
  addSpend(day: string, usd: number): Promise<Spend>;
  /** Every stored brief, newest first. */
  index(): Promise<BriefIndexEntry[]>;
  /** Insert or replace one row (by key). */
  addToIndex(b: Brief): Promise<void>;
}
const sortIndex = (rows: BriefIndexEntry[]) => [...rows].sort((a, b) => b.generatedAt.localeCompare(a.generatedAt));
const INDEX = "briefs/index.json";

export const briefKey = (key: string) => `briefs/v1/${key}.json`;
const spendKey = (day: string) => `briefs/spend/${day}.json`;
const opts = { access: "private", contentType: "application/json", addRandomSuffix: false, allowOverwrite: true } as const;

async function readJson(path: string, latest = false): Promise<unknown> {
  const res = await get(path, { access: "private", useCache: !latest });
  if (!res || res.statusCode !== 200) return null;
  return JSON.parse(await new Response(res.stream).text());
}

export const blobBriefStore: BriefStore = {
  name: "blob",
  async get(key, o) { const r = Brief.safeParse(await readJson(briefKey(key), o?.latest)); return r.success ? r.data : null; },
  async put(key, b) { await put(briefKey(key), JSON.stringify(b), opts); },
  async spend(day) { const s = (await readJson(spendKey(day)).catch(() => null)) as Spend | null; return s ?? { usd: 0, n: 0 }; },
  // Read-modify-write: two briefs finishing in the same second can lose one increment. Accepted at ≤ 15 briefs/day (ADR 0014).
  async addSpend(day, usd) { const s = await this.spend(day); const next = { usd: Math.round((s.usd + usd) * 1e5) / 1e5, n: s.n + 1 }; await put(spendKey(day), JSON.stringify(next), opts); return next; },
  async index() {
    const r = z.array(BriefIndexEntry).safeParse(await readJson(INDEX).catch(() => null));
    const rows: BriefIndexEntry[] = r.success ? r.data : [];
    // Self-heal (ADR 0014 B11a): Blob reads can trail a write by seconds, so two briefs written close together can
    // lose a row in the read-modify-write. One list call finds stored briefs missing from the index; read only those.
    const have = new Set(rows.map((x) => x.key));
    const missing: string[] = [];
    let cursor: string | undefined;
    do {
      const page = await list({ prefix: "briefs/v1/", cursor, limit: 1000 });
      for (const b of page.blobs) { const k = decodeURIComponent(b.pathname.replace(/^briefs\/v1\//, "").replace(/\.json$/, "")); if (!have.has(k)) missing.push(k); }
      cursor = page.hasMore ? page.cursor : undefined;
    } while (cursor);
    if (!missing.length && r.success) return sortIndex(rows);
    for (const k of missing) { const brief = await this.get(k).catch(() => null); if (brief) rows.push(indexEntry(brief)); }
    const sorted = sortIndex(rows);
    await put(INDEX, JSON.stringify(sorted), opts);
    return sorted;
  },
  // Read-modify-write, same accepted race as the ledger: a lost row comes back on the next backfill.
  async addToIndex(b) { const rows = (await this.index()).filter((r) => r.key !== b.key); await put(INDEX, JSON.stringify(sortIndex([indexEntry(b), ...rows])), opts); },
};

export function memoryBriefStore(): BriefStore & { data: Map<string, Brief>; ledger: Map<string, Spend> } {
  const data = new Map<string, Brief>();
  const ledger = new Map<string, Spend>();
  return {
    name: "memory", data, ledger,
    get: async (k) => data.get(k) ?? null,
    put: async (k, b) => void data.set(k, b),
    spend: async (d) => ledger.get(d) ?? { usd: 0, n: 0 },
    addSpend: async (d, usd) => { const s = ledger.get(d) ?? { usd: 0, n: 0 }; const n = { usd: s.usd + usd, n: s.n + 1 }; ledger.set(d, n); return n; },
    index: async () => sortIndex([...data.values()].map(indexEntry)),
    addToIndex: async () => {}, // derived from data
  };
}

const defaultBriefStore = (env: Record<string, string | undefined> = process.env): BriefStore =>
  env.BLOB_READ_WRITE_TOKEN || env.BLOB_STORE_ID ? blobBriefStore : memoryBriefStore();

let active: BriefStore | null = null;
export const getBriefStore = () => (active ??= defaultBriefStore());
export const setBriefStore = (s: BriefStore | null) => void (active = s);
