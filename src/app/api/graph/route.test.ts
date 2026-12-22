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
    if (u.includes("openalex")) return json({ results: [] }); // MW.ref.recover title search: no match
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
    const s2Calls = () => f.mock.calls.filter(([u]) => !String(u).includes("openalex")).length;
    const first = Graph.parse(await (await call("2601.00001")).json());
    expect(first.meta.source).toBe("live");
    expect(s2Calls()).toBe(2);
    const scrapeCalls = f.mock.calls.length; // + MW.ref.recover title searches for the detached rows
    expect(store.data.has("2601.00001")).toBe(true);
    const second = Graph.parse(await (await call("2601.00001")).json());
    expect(second.meta.source).toBe("stored");
    expect(f).toHaveBeenCalledTimes(scrapeCalls); // no new S2 or OpenAlex calls: recovery runs on the first scrape only
    expect(second.nodes).toEqual(first.nodes); // same rules, same graph
  });

  it("lanes-mode scrape (batch throttled) is served and saved for 1 h (ADR 0015), so repeat views don't re-ask", async () => {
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
    expect(store.data.get("2601.00001")?.refEdges).toBeNull();
    const f = vi.fn(); vi.stubGlobal("fetch", f);
    expect(Graph.parse(await (await call("2601.00001")).json()).meta.source).toBe("stored");
    expect(f).not.toHaveBeenCalled();
  });

  it("zero-reference scrape (bibliography not parsed yet) is served, cached 1 h, saved for 1 d", async () => {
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
    expect(store.data.get("2601.00001")?.references).toEqual([]);
    expect(store.data.get("2601.00001")?.fetchedAt).toBeTruthy();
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

/* ---------- ADR 0015: every S2 answer is kept; 90-day freshness for complete bundles ---------- */
const daysAgo = (d: number) => new Date(Date.now() - d * 86_400_000).toISOString();
describe("S2 freshness (ADR 0015)", () => {
  it("complete bundle 89 days old → stored, 0 calls; 91 days old → re-scraped once and re-saved", async () => {
    const store = memoryStore({ "2601.00001": { ...BUNDLE, fetchedAt: daysAgo(89) } });
    setStore(store);
    const none = vi.fn(); vi.stubGlobal("fetch", none);
    expect(Graph.parse(await (await call("2601.00001")).json()).meta.source).toBe("stored");
    expect(none).not.toHaveBeenCalled();
    store.data.set("2601.00001", { ...BUNDLE, fetchedAt: daysAgo(91) });
    vi.stubGlobal("fetch", fakeS2());
    expect(Graph.parse(await (await call("2601.00001")).json()).meta.source).toBe("live");
    expect(Date.now() - Date.parse(store.data.get("2601.00001")!.fetchedAt!)).toBeLessThan(60_000);
  });
  it("stale bundle + S2 busy → the old answer, not an error", async () => {
    vi.useFakeTimers();
    setStore(memoryStore({ "2601.00001": { ...BUNDLE, fetchedAt: daysAgo(120) } }));
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 429, headers: { "retry-after": "1" } })));
    const p = call("2601.00001");
    await vi.runAllTimersAsync();
    const r = await p;
    vi.useRealTimers();
    expect(r.status).toBe(200);
    expect(Graph.parse(await r.json()).meta.source).toBe("stored");
  });
  it("a stale complete bundle is never replaced by a throttled (lanes) re-scrape", async () => {
    vi.useFakeTimers();
    const store = memoryStore({ "2601.00001": { ...BUNDLE, fetchedAt: daysAgo(100) } });
    setStore(store);
    vi.stubGlobal("fetch", fakeS2(429));
    const p = call("2601.00001");
    await vi.runAllTimersAsync();
    const g = Graph.parse(await (await p).json());
    vi.useRealTimers();
    expect(g.meta.branchMode).toBe("branches");
    expect(store.data.get("2601.00001")!.refEdges).not.toBeNull();
  });
  it("not indexed → remembered 1 d: the second view makes 0 S2 calls", async () => {
    const store = memoryStore(); setStore(store);
    const f = vi.fn(async () => new Response("{}", { status: 404 })); vi.stubGlobal("fetch", f);
    expect((await call("2699.99997")).status).toBe(404);
    const n = f.mock.calls.length;
    expect((await call("2699.99997")).status).toBe(404);
    expect(f.mock.calls.length).toBe(n);
  });
});

/* ---------- OPP-2.1: papers not on arXiv, by DOI or Semantic Scholar id. LSTM (1997) has no arXiv id. ---------- */
const LSTM_S2 = "2e9d221c206e9503ceb452302d68d10e293f2a10";
const LSTM_DOI = "10.1162/neco.1997.9.8.1735";
const ref = (id: string, title: string, year: number) => ({ isInfluential: false, intents: ["background"], contexts: [], citedPaper: { paperId: id, externalIds: {}, title, year, citationCount: 1, authors: [{ authorId: "a1", name: "S. Hochreiter" }] } });
function fakeLstm() {
  const urls: string[] = [];
  const f = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    urls.push(url + (init?.body ? ` ${init.body}` : ""));
    if (url.includes(`/paper/DOI:${LSTM_DOI}?`)) return Response.json({ paperId: LSTM_S2, externalIds: { DOI: LSTM_DOI } });
    if (url.includes(`/paper/${LSTM_S2}/references`)) return Response.json({ data: [ref("r1", "Untersuchungen zu dynamischen neuronalen Netzen", 1991), ref("r2", "Learning long-term dependencies with gradient descent is difficult", 1994)] });
    if (url.includes("/paper/batch")) return Response.json([
      { paperId: LSTM_S2, externalIds: { DOI: LSTM_DOI }, title: "Long Short-Term Memory", year: 1997, referenceCount: 2, publicationDate: "1997-11-01", authors: [{ authorId: "a1", name: "S. Hochreiter" }] },
      { paperId: "r1", references: [] },
      { paperId: "r2", references: [{ paperId: "r1" }] },
    ]);
    return new Response("{}", { status: 404 });
  });
  /** Semantic Scholar calls only: the author-name lookup goes to OpenAlex (ADR 0017). */
  return { f, s2: () => urls.filter((u) => u.includes("semanticscholar.org")) };
}

describe("GET /api/graph/[id] for papers not on arXiv (OPP-2.1)", () => {
  it("s2:<id> → 200 Graph keyed s2:, arxivId null, same 2 S2 calls, stored under bundles/v1/s2:<id>", async () => {
    const store = memoryStore();
    setStore(store);
    const { f, s2 } = fakeLstm();
    vi.stubGlobal("fetch", f);
    const g = Graph.parse(await (await call(`s2:${LSTM_S2}`)).json());
    expect(g.head).toMatchObject({ key: `s2:${LSTM_S2}`, arxivId: null, s2PaperId: LSTM_S2, title: "Long Short-Term Memory" });
    expect(g.stats.refs).toBe(2);
    expect(g.nodes.find((n) => n.id === "r2")!.parent).toBe("r1");
    expect(s2().length).toBe(2);
    expect(s2()[1]).toContain(`"ids":["${LSTM_S2}","r1","r2"]`);
    expect(await store.get(`s2:${LSTM_S2}`)).not.toBeNull();
  });
  it("DOI → resolves to the S2 key with one extra call (doi.org-style path segments)", async () => {
    setStore(memoryStore());
    const { f, s2 } = fakeLstm();
    vi.stubGlobal("fetch", f);
    const g = Graph.parse(await (await call(`doi:${LSTM_DOI}`)).json());
    expect(g.head.key).toBe(`s2:${LSTM_S2}`);
    expect(s2().length).toBe(3);
    // ADR 0015: the DOI → id answer and the bundle are both kept, so a repeat view makes 0 S2 calls
    await call(`doi:${LSTM_DOI}`);
    expect(s2().length).toBe(3);
  });
  it("unknown DOI → 404 naming the DOI", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 404 })));
    const r = await call("10.9999/does.not.exist");
    expect(r.status).toBe(404);
    expect((await r.json()).message).toContain("10.9999/does.not.exist");
  });
});
