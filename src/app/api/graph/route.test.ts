import { afterEach, describe, expect, it, vi } from "vitest";
import { GET } from "./[...id]/route";
import { Graph } from "@/lib/schema";

const call = (id: string, q = "") => GET(new Request(`http://x/api/graph/${id}${q}`), { params: Promise.resolve({ id: id.split("/") }) });
const SEEDS = ["1706.03762", "2005.11401", "2106.09685", "2202.05262", "2605.15156"];

afterEach(() => vi.unstubAllGlobals());

describe("GET /api/graph/[id] contract", () => {
  it.each(SEEDS)("seed %s → 200, zod-valid Graph, 30-day CDN cache, 0 S2 calls", async (id) => {
    const f = vi.fn();
    vi.stubGlobal("fetch", f);
    const r = await call(id);
    expect(r.status).toBe(200);
    expect(r.headers.get("cache-control")).toBe("public, s-maxage=2592000, stale-while-revalidate=604800");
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
