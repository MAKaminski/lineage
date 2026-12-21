import { get, put } from "@vercel/blob";
import { RawBundle } from "./schema";

/**
 * BE.bundle.store — long storage for scraped papers (ADR 0002).
 *
 * Holds the RawBundle (the two Semantic Scholar responses, parsed), not the Graph:
 * the Graph is re-derived from it by Tier 0 rules in ~5 ms, so a rule change never
 * needs a re-scrape. One private Vercel Blob object per paper, kept forever.
 * The CDN in front of /api/graph is the short-term cache (1 day).
 *
 * Key: bundles/v1/{key}.json   key = arXiv id, or "s2:<40-hex>" for papers not on arXiv (OPP-2.1, no migration)
 *      (v1 = RawBundle shape; bump on a breaking change)
 */
export interface BundleStore {
  readonly name: "blob" | "memory" | "off";
  get(key: string): Promise<RawBundle | null>;
  put(key: string, raw: RawBundle): Promise<void>;
  /** BE.s2.memo (ADR 0015): small S2 answers that are not bundles — DOI → key, "not found". Optional: a store without it just re-asks. */
  getMemo?(path: string): Promise<Memo | null>;
  putMemo?(path: string, m: Memo): Promise<void>;
}
/** at = when S2 answered; key = DOI resolution (null = S2 has no such DOI). */
export interface Memo { at: string; key?: string | null }
export const memoPath = { doi: (doi: string) => `memo/v1/doi/${encodeURIComponent(doi)}.json`, miss: (key: string) => `memo/v1/miss/${encodeURIComponent(key)}.json` };

export const bundleKey = (key: string) => `bundles/v1/${key}.json`;

/** Stored bundles are written by us, but parse anyway: a shape drift must read as a miss, not a crash. */
function parseStored(text: string): RawBundle | null {
  const r = RawBundle.safeParse(JSON.parse(text));
  return r.success ? r.data : null;
}

export const blobStore: BundleStore = {
  name: "blob",
  async get(key) {
    const res = await get(bundleKey(key), { access: "private" });
    if (!res || res.statusCode !== 200) return null;
    const raw = parseStored(await new Response(res.stream).text());
    // Bundles saved before ADR 0015 carry no fetchedAt: their upload time is when S2 answered.
    return raw && !raw.fetchedAt ? { ...raw, fetchedAt: new Date(res.blob.uploadedAt).toISOString() } : raw;
  },
  async getMemo(path) {
    const res = await get(path, { access: "private" });
    if (!res || res.statusCode !== 200) return null;
    const m = JSON.parse(await new Response(res.stream).text()) as Memo;
    return typeof m?.at === "string" ? m : null;
  },
  async putMemo(path, m) {
    await put(path, JSON.stringify(m), { access: "private", contentType: "application/json", addRandomSuffix: false, allowOverwrite: true });
  },
  async put(key, raw) {
    await put(bundleKey(key), JSON.stringify(raw), {
      access: "private",
      contentType: "application/json",
      addRandomSuffix: false,
      allowOverwrite: true, // a re-scrape (e.g. lanes → branches) replaces the old copy
    });
  },
};

export const offStore: BundleStore = { name: "off", get: async () => null, put: async () => {} };

/** In-process store for tests and local experiments. */
export function memoryStore(seed: Record<string, RawBundle> = {}): BundleStore & { data: Map<string, RawBundle>; memos: Map<string, Memo> } {
  // Like Blob's upload time: a bundle put without fetchedAt is stamped with the time it was stored.
  const stamp = (raw: RawBundle) => (raw.fetchedAt ? raw : { ...raw, fetchedAt: new Date().toISOString() });
  const data = new Map(Object.entries(seed).map(([k, v]) => [k, stamp(v)]));
  const memos = new Map<string, Memo>();
  return {
    name: "memory", data, memos,
    get: async (id) => data.get(id) ?? null, put: async (id, raw) => void data.set(id, stamp(raw)),
    getMemo: async (p) => memos.get(p) ?? null, putMemo: async (p, m) => void memos.set(p, m),
  };
}

/** Blob is on when the project has a store connected (token locally, OIDC + store id on Vercel). */
export function defaultStore(env: Record<string, string | undefined> = process.env): BundleStore {
  return env.BLOB_READ_WRITE_TOKEN || env.BLOB_STORE_ID ? blobStore : offStore;
}

let active: BundleStore | null = null;
/** The store the request path uses. Route files may only export handlers, so tests swap it here. */
export const getStore = () => (active ??= defaultStore());
export const setStore = (s: BundleStore | null) => void (active = s);
