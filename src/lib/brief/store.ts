import { get, put } from "@vercel/blob";
import { Brief } from "./schema";

/**
 * BE.brief.store — same pattern as BE.bundle.store (ADR 0002): private Vercel Blob, one object per paper, kept forever.
 *   briefs/v1/{arxivId}.json   the Brief (written once; a model call is the expensive part)
 *   briefs/spend/{YYYY-MM-DD}.json   { usd, n } — the daily spend ledger read by MW.brief.budget
 * Off (no Blob connected) means no cache and no ledger: briefs still generate, the cap is then per-process only.
 */
export interface Spend { usd: number; n: number }
export interface BriefStore {
  readonly name: "blob" | "memory" | "off";
  get(key: string): Promise<Brief | null>;
  put(key: string, b: Brief): Promise<void>;
  spend(day: string): Promise<Spend>;
  addSpend(day: string, usd: number): Promise<Spend>;
}

export const briefKey = (key: string) => `briefs/v1/${key}.json`;
const spendKey = (day: string) => `briefs/spend/${day}.json`;
const opts = { access: "private", contentType: "application/json", addRandomSuffix: false, allowOverwrite: true } as const;

async function readJson(path: string): Promise<unknown> {
  const res = await get(path, { access: "private" });
  if (!res || res.statusCode !== 200) return null;
  return JSON.parse(await new Response(res.stream).text());
}

export const blobBriefStore: BriefStore = {
  name: "blob",
  async get(key) { const r = Brief.safeParse(await readJson(briefKey(key))); return r.success ? r.data : null; },
  async put(key, b) { await put(briefKey(key), JSON.stringify(b), opts); },
  async spend(day) { const s = (await readJson(spendKey(day)).catch(() => null)) as Spend | null; return s ?? { usd: 0, n: 0 }; },
  // Read-modify-write: two briefs finishing in the same second can lose one increment. Accepted at ≤ 15 briefs/day (ADR 0014).
  async addSpend(day, usd) { const s = await this.spend(day); const next = { usd: Math.round((s.usd + usd) * 1e5) / 1e5, n: s.n + 1 }; await put(spendKey(day), JSON.stringify(next), opts); return next; },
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
  };
}

const defaultBriefStore = (env: Record<string, string | undefined> = process.env): BriefStore =>
  env.BLOB_READ_WRITE_TOKEN || env.BLOB_STORE_ID ? blobBriefStore : memoryBriefStore();

let active: BriefStore | null = null;
export const getBriefStore = () => (active ??= defaultBriefStore());
export const setBriefStore = (s: BriefStore | null) => void (active = s);
