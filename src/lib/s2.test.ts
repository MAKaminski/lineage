import { afterEach, describe, expect, it, vi } from "vitest";
import { buildLive } from "./build";
import { s2Client, S2Error, REQUEST_POLICY, type RetryPolicy } from "./s2";
import { Graph } from "./schema";

const FAST: RetryPolicy = { retries: 2, backoffMs: () => 0, timeoutMs: 2000, maxRetryAfterMs: 0 };
const json = (body: unknown, status = 200, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });

/** Synthetic S2-shaped responses (no real S2 content). */
const ref = (i: number, year: number, extra: Record<string, unknown> = {}) => ({
  isInfluential: i === 1, intents: i % 2 ? ["methodology"] : [], contexts: [`ctx ${i}`, `ctx ${i}`],
  citedPaper: { paperId: `p${i}`, externalIds: { ArXiv: `1${i}01.0000${i}` }, title: `Paper ${i}`, year, citationCount: i, authors: [{ authorId: `a${i}`, name: `Author ${i}` }] },
  ...extra,
});
const batchRow = (id: string, refs: string[]) => ({ paperId: id, title: id, year: 2020, references: refs.map((r) => ({ paperId: r })) });

function mockS2(script: ((url: string, init?: RequestInit) => Response)[]) {
  const calls: { url: string; init?: RequestInit }[] = [];
  const f = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init });
    const next = script.shift();
    if (!next) throw new Error(`unexpected call ${url}`);
    return next(String(url), init);
  });
  return { f: f as unknown as typeof fetch, calls };
}

afterEach(() => vi.unstubAllEnvs());

describe("MW.s2.fetch", () => {
  it("request policy is 2 retries at 1 s / 2 s with an 8 s timeout", () => {
    expect(REQUEST_POLICY.retries).toBe(2);
    expect([REQUEST_POLICY.backoffMs(1), REQUEST_POLICY.backoffMs(2)]).toEqual([1000, 2000]);
    expect(REQUEST_POLICY.timeoutMs).toBe(8000);
  });

  it("sends no x-api-key when S2_API_KEY is unset", async () => {
    vi.stubEnv("S2_API_KEY", "");
    const { f, calls } = mockS2([() => json({ data: [] })]);
    await s2Client(FAST, f).references("2605.15156");
    expect((calls[0].init?.headers as Record<string, string>)["x-api-key"]).toBeUndefined();
  });

  it("sends x-api-key when S2_API_KEY is set", async () => {
    vi.stubEnv("S2_API_KEY", "test-key");
    const { f, calls } = mockS2([() => json({ data: [] })]);
    await s2Client(FAST, f).references("2605.15156");
    expect((calls[0].init?.headers as Record<string, string>)["x-api-key"]).toBe("test-key");
  });

  it("asks for limit=1000 and follows `next` pages", async () => {
    const { f, calls } = mockS2([() => json({ data: [ref(1, 2019)], next: 1000 }), () => json({ data: [ref(2, 2020)] })]);
    const out = await s2Client(FAST, f).references("2605.15156");
    expect(out).toHaveLength(2);
    expect(calls[0].url).toContain("limit=1000");
    expect(calls[1].url).toContain("offset=1000");
  });

  it("chunks batch calls at 500 ids", async () => {
    const ids = Array.from({ length: 1201 }, (_, i) => `id${i}`);
    const { f, calls } = mockS2([0, 1, 2].map(() => (_u: string, init?: RequestInit) => json((JSON.parse(String(init!.body)).ids as string[]).map(() => null))));
    const out = await s2Client(FAST, f).batch(ids);
    expect(out).toHaveLength(1201);
    expect(calls.map((c) => JSON.parse(String(c.init!.body)).ids.length)).toEqual([500, 500, 201]);
  });

  it("keyed: successive calls start ≥ min interval apart; keyless: no pacing", async () => {
    const starts: number[] = [];
    const f = (async () => { starts.push(performance.now()); return json({ data: [] }); }) as unknown as typeof fetch;
    const paced = s2Client(FAST, f, 200);
    await paced.references("a");
    await paced.references("b");
    expect(starts[1] - starts[0]).toBeGreaterThanOrEqual(195);
    starts.length = 0;
    const free = s2Client(FAST, f, 0);
    await free.references("a");
    await free.references("b");
    expect(starts[1] - starts[0]).toBeLessThan(50);
  });

  it("pacing interval is 1,050 ms only when S2_API_KEY is set", async () => {
    const { minIntervalMs } = await import("./s2");
    vi.stubEnv("S2_API_KEY", "k");
    expect(minIntervalMs()).toBe(1050);
    vi.stubEnv("S2_API_KEY", "");
    expect(minIntervalMs()).toBe(0);
  });

  it("429 → retry → success", async () => {
    const { f, calls } = mockS2([() => json({}, 429), () => json({ data: [ref(1, 2019)] })]);
    const c = s2Client(FAST, f);
    expect(await c.references("2605.15156")).toHaveLength(1);
    expect(calls).toHaveLength(2);
    expect(c.stats.retries).toBe(1);
  });

  it("429 × 3 → throws busy with Retry-After", async () => {
    const { f } = mockS2([0, 1, 2].map(() => () => json({}, 429, { "retry-after": "7" })));
    await expect(s2Client(FAST, f).references("x")).rejects.toMatchObject({ kind: "busy", retryAfter: 7 });
  });

  it("404 → not_found without retrying", async () => {
    const { f, calls } = mockS2([() => json({ error: "Paper not found" }, 404)]);
    await expect(s2Client(FAST, f).references("x")).rejects.toBeInstanceOf(S2Error);
    expect(calls).toHaveLength(1);
  });
});

describe("MW.graph.build live path (P1: 2 calls)", () => {
  it("builds a valid Graph from references + batch, deduping contexts", async () => {
    const { f, calls } = mockS2([
      () => json({ data: [ref(1, 2017), ref(2, 2019), ref(3, 2021), { isInfluential: false, intents: [], contexts: [], citedPaper: { paperId: null, title: "Unresolved" } }] }),
      () => json([{ paperId: "HEAD", title: "Head Paper", year: 2026, referenceCount: 4, authors: [{ authorId: "h", name: "Head Author" }], externalIds: { ArXiv: "2605.15156" } }, batchRow("p1", []), batchRow("p2", ["p1"]), batchRow("p3", ["p2", "p1"])]),
    ]);
    const { graph, s2 } = await buildLive("2605.15156", FAST, f);
    expect(Graph.safeParse(graph).success).toBe(true);
    expect(s2.calls).toBe(2);
    expect(calls[1].init?.method).toBe("POST");
    expect(JSON.parse(String(calls[1].init!.body)).ids).toEqual(["ARXIV:2605.15156", "p1", "p2", "p3"]);
    expect(graph.meta.branchMode).toBe("branches");
    expect(graph.nodes.find((n) => n.id === "p3")!.parent).toBe("p1"); // influential first, then most recent
    expect(graph.nodes.find((n) => n.id === "p1")!.contexts).toEqual(["ctx 1"]);
    expect(graph.stats.resolved).toBe(3);
  });

  it("batch throttled → HEAD via single GET, lanes mode", async () => {
    const { f, calls } = mockS2([
      () => json({ data: [ref(1, 2017), ref(2, 2019)] }),
      () => json({}, 429), () => json({}, 429), () => json({}, 429),
      () => json({ paperId: "HEAD", title: "Head Paper", year: 2026, referenceCount: 2, authors: [] }),
    ]);
    const { graph } = await buildLive("2605.15156", FAST, f);
    expect(graph.meta.branchMode).toBe("lanes");
    expect(calls.at(-1)!.url).toContain("/paper/ARXIV:2605.15156?fields=");
  });

  it("unknown paper → not_found", async () => {
    const { f } = mockS2([() => json({ error: "Paper not found" }, 404)]);
    await expect(buildLive("2699.99999", FAST, f)).rejects.toMatchObject({ kind: "not_found" });
  });
});
