import { afterEach, describe, expect, it, vi } from "vitest";
import { GET } from "./[...id]/route";
import { Graph, RawBundle } from "@/lib/schema";
import { memoryStore, setStore, type BundleStore } from "@/lib/store";
import partial from "../../../../fixtures/min/_partial.json";

const call = (id: string, q = "") => GET(new Request(`http://x/api/graph/${id}${q}`), { params: Promise.resolve({ id: id.split("/") }) });
const CACHE_OK = "public, s-maxage=86400, stale-while-revalidate=604800";
const SEEDS = ["1706.03762", "2005.11401", "2106.09685", "2202.05262", "2605.15156"];

afterEach(() => { vi.unstubAllGlobals(); setStore(null); });

describe("GET /api/graph/[id] contract", () => {
  it.each(SEEDS)("seed %s → 200, zod-valid Graph, 1-day CDN cache, 0 S2 calls", async (id) => {
    const f = vi.fn();
    vi.stubGlobal("fetch", f);
    const r = await call(id);
    expect(r.status).toBe(200);
    expect(r.headers.get("cache-control")).toBe(CACHE_OK);
    expect(Graph.safeParse(await r.json()).success).toBe(true);
    expect(f).not.toHaveBeenCalled();
  });

  it("bad id → 400 bad_id", async () => {
    const r = await call("26O5.15156");
    expect(r.status).toBe(400);
    expect((await r.json()).error).toBe("bad_id");
  });

  it("depth=2 → 400 (depth 1 only)", async () => {
    expect((await call("2605.15156", "?depth=2")).status).toBe(400);
  });

  it("not in S2 → 404 cached 1 h", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 404 })));
    const r = await call("2699.99999");
    expect(r.status).toBe(404);
    expect(r.headers.get("cache-control")).toBe("public, s-maxage=3600");
  });

  it("throttled → 503 + Retry-After, never cached", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 429, headers: { "retry-after": "3" } })));
    const p = call("2699.99998");
    await vi.runAllTimersAsync();
    const r = await p;
    vi.useRealTimers();
    expect(r.status).toBe(503);
    expect(r.headers.get("cache-control")).toBe("no-store");
    expect(r.headers.get("retry-after")).toBe("3");
    expect((await r.json()).error).toBe("upstream_busy");
  });
});

/* ---------- BE.bundle.store: long storage in front of the scrape ---------- */

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const BUNDLE = RawBundle.parse(partial);
/** Synthetic S2: call 1 references, call 2 batch (HEAD + ref→ref edges). batchStatus 429 → lanes mode. */
function fakeS2(batchStatus = 200) {
  return vi.fn(async (url: string | URL | Request) => {
    const u = String(url);
    if (u.includes("/references")) return json({ data: BUNDLE.references });
    if (u.includes("/paper/batch")) {
      if (batchStatus !== 200) return json({}, batchStatus);
      const edges = new Map((BUNDLE.refEdges ?? []).map((e) => [e.id, e.refs]));
      const ids = [...new Set(BUNDLE.references.map((r) => r.citedPaper?.paperId).filter((x): x is string => !!x))];
      return json([{ ...BUNDLE.paper }, ...ids.map((id) => ({ paperId: id, references: (edges.get(id) ?? []).map((r) => ({ paperId: r })) }))]);
    }
    return json({ ...BUNDLE.paper }); // single HEAD (lanes fallback)
  });
}

describe("GET /api/graph/[id] with long storage", () => {
  it("stored paper → 200 from storage, 0 S2 calls, source=stored", async () => {
    setStore(memoryStore({ "2601.00001": BUNDLE }));
    const f = vi.fn();
    vi.stubGlobal("fetch", f);
    const r = await call("2601.00001");
    expect(r.status).toBe(200);
    expect(r.headers.get("cache-control")).toBe(CACHE_OK);
    const g = Graph.parse(await r.json());
    expect(g.meta.source).toBe("stored");
    expect(g.meta.s2Calls).toBe(0);
    expect(f).not.toHaveBeenCalled();
  });

  it("first request scrapes once and saves; the second is served from storage", async () => {
    const store = memoryStore();
    setStore(store);
    const f = fakeS2();
    vi.stubGlobal("fetch", f);
    const first = Graph.parse(await (await call("2601.00001")).json());
    expect(first.meta.source).toBe("live");
    expect(f).toHaveBeenCalledTimes(2);
    expect(store.data.has("2601.00001")).toBe(true);
    const second = Graph.parse(await (await call("2601.00001")).json());
    expect(second.meta.source).toBe("stored");
    expect(f).toHaveBeenCalledTimes(2); // no new S2 calls
    expect(second.nodes).toEqual(first.nodes); // same rules, same graph
  });

  it("lanes-mode scrape (batch throttled) is served but not saved", async () => {
    vi.useFakeTimers();
    const store = memoryStore();
    setStore(store);
    vi.stubGlobal("fetch", fakeS2(429));
    const p = call("2601.00001");
    await vi.runAllTimersAsync();
    const r = await p;
    vi.useRealTimers();
    expect(r.status).toBe(200);
    expect(r.headers.get("cache-control")).toBe("public, s-maxage=300");
    expect(store.data.size).toBe(0);
  });

  it("zero-reference scrape (bibliography not parsed yet) is served, cached 1 h, not saved", async () => {
    const store = memoryStore();
    setStore(store);
    vi.stubGlobal("fetch", vi.fn(async (url: string | URL | Request) => {
      const u = String(url);
      if (u.includes("/references")) return json({ data: [] });
      if (u.includes("/paper/batch")) return json([{ ...BUNDLE.paper, referenceCount: 0 }]);
      return json({ ...BUNDLE.paper });
    }));
    const r = await call("2601.00001");
    expect(r.status).toBe(200);
    expect(r.headers.get("cache-control")).toBe("public, s-maxage=3600");
    expect(store.data.size).toBe(0);
  });

  it("S2 0 refs + OpenAlex refs → served, saved with refSource=openalex, next view from storage keeps the stamp", async () => {
    const store = memoryStore();
    setStore(store);
    const oaW = (n: number, refs: number[]) => ({ id: `https://openalex.org/W${n}`, ids: {}, title: `Ref ${n}`, publication_year: 2020 + n, authorships: [], referenced_works: refs.map((r) => `https://openalex.org/W${r}`) });
    vi.stubGlobal("fetch", vi.fn(async (url: string | URL | Request) => {
      const u = String(url);
      if (u.includes("/references")) return json({ data: [] });
      if (u.includes("/paper/batch")) return json([{ ...BUNDLE.paper, referenceCount: 0 }]);
      if (u.includes("/works/doi:")) return json({ id: "https://openalex.org/W0", referenced_works: ["https://openalex.org/W1", "https://openalex.org/W2"], referenced_works_count: 2 });
      return json({ results: [oaW(1, []), oaW(2, [1])] });
    }));
    const r = await call("2601.00001");
    expect(r.status).toBe(200);
    expect(r.headers.get("cache-control")).toBe(CACHE_OK);
    const first = Graph.parse(await r.json());
    expect(first.meta.refSource).toBe("openalex");
    expect(first.stats.refs).toBe(2);
    expect(store.data.get("2601.00001")?.refSource).toBe("openalex");
    vi.stubGlobal("fetch", vi.fn(() => { throw new Error("no upstream on a stored paper"); }));
    const second = Graph.parse(await (await call("2601.00001")).json());
    expect(second.meta.source).toBe("stored");
    expect(second.meta.refSource).toBe("openalex");
    expect(second.nodes).toEqual(first.nodes);
  });

  it("storage down → still scrapes and returns 200", async () => {
    const broken: BundleStore = { name: "blob", get: async () => { throw new Error("blob 500"); }, put: async () => { throw new Error("blob 500"); } };
    setStore(broken);
    vi.stubGlobal("fetch", fakeS2());
    const r = await call("2601.00001");
    expect(r.status).toBe(200);
    expect(Graph.parse(await r.json()).meta.source).toBe("live");
  });
});
