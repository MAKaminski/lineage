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
}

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
    return parseStored(await new Response(res.stream).text());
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
export function memoryStore(seed: Record<string, RawBundle> = {}): BundleStore & { data: Map<string, RawBundle> } {
  const data = new Map(Object.entries(seed));
  return { name: "memory", data, get: async (id) => data.get(id) ?? null, put: async (id, raw) => void data.set(id, raw) };
}

/** Blob is on when the project has a store connected (token locally, OIDC + store id on Vercel). */
export function defaultStore(env: Record<string, string | undefined> = process.env): BundleStore {
  return env.BLOB_READ_WRITE_TOKEN || env.BLOB_STORE_ID ? blobStore : offStore;
}

let active: BundleStore | null = null;
/** The store the request path uses. Route files may only export handlers, so tests swap it here. */
export const getStore = () => (active ??= defaultStore());
export const setStore = (s: BundleStore | null) => void (active = s);
