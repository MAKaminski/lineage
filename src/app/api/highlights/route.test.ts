import { generateKeyPairSync } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GET } from "./route";
import { GET as CRON } from "../cron/highlights/route";
import { build, memoryHighlights, setHighlightsStore } from "@/lib/highlights";
import { Highlights } from "@/lib/schema";

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); setHighlightsStore(null); });

const stored = build({ paper: [["1706.03762", "Attention is All you Need", 5, 2, 9]], author: [], repo: [] }, "blob", "2026-12-08T06:00:00.000Z");

describe("GET /api/highlights", () => {
  it("serves the stored payload, zod-valid, 1 h CDN cache, CORS open, no PostHog call", async () => {
    const f = vi.fn();
    vi.stubGlobal("fetch", f);
    setHighlightsStore(memoryHighlights(stored));
    const r = await GET();
    expect(r.status).toBe(200);
    expect(r.headers.get("cache-control")).toBe("public, s-maxage=3600, stale-while-revalidate=86400");
    expect(r.headers.get("access-control-allow-origin")).toBe("*");
    const body = await r.json();
    expect(Highlights.safeParse(body).success).toBe(true);
    expect(body.papers[0].key).toBe("1706.03762");
    expect(f).not.toHaveBeenCalled();
  });
  it("store error → status unavailable, cached 5 min", async () => {
    setHighlightsStore({ name: "blob", get: async () => { throw new Error("down"); }, put: async () => {} });
    const r = await GET();
    expect(r.headers.get("cache-control")).toBe("public, s-maxage=300");
    expect((await r.json()).status).toBe("unavailable");
  });
});

describe("GET /api/cron/highlights", () => {
  const call = (auth?: string) => CRON(new Request("http://x/api/cron/highlights", { headers: auth ? { authorization: auth } : {} }));

  it("refuses without CRON_SECRET configured, and with a wrong bearer", async () => {
    expect((await call("Bearer x")).status).toBe(500);
    vi.stubEnv("CRON_SECRET", "s3");
    expect((await call("Bearer nope")).status).toBe(401);
  });

  it("queries 3 kinds, ranks, writes the store", async () => {
    vi.stubEnv("CRON_SECRET", "s3");
    vi.stubEnv("POSTHOG_PERSONAL_API_KEY", "test-key");
    const results: Record<string, unknown[][]> = {
      paper_viewed: [["2605.15156", "MeMo", 4, 0, 6]],
      author_timeline_viewed: [["A5103024730", "Ashish Vaswani", 2, 1, 2]],
      repo_mapped: [["moov-io/watchman", null, 1, 0, 1]],
    };
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init: RequestInit) => {
      const ev = String(JSON.parse(String(init.body)).query.query).match(/event = '([a-z_]+)'/)![1];
      return Response.json({ results: results[ev] });
    }));
    const store = memoryHighlights();
    setHighlightsStore(store);
    const r = await call("Bearer s3");
    expect(r.status).toBe(200);
    expect(store.value?.papers.map((p) => p.key)).toEqual(["2605.15156"]);
    expect(store.value?.authors.map((p) => p.key)).toEqual(["A5103024730"]);
    expect(store.value?.repos).toEqual([]); // 1 person: under the floor
  });

  // ---- ADR 0014: Search Console in the same run ----
  const posthog = (init: RequestInit) => {
    const ev = String(JSON.parse(String(init.body)).query.query).match(/event = '([a-z_]+)'/)![1];
    return Response.json({ results: ev === "paper_viewed" ? [["2605.15156", "MeMo", 4, 0, 6]] : [] });
  };
  const sa = () => {
    const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
    return JSON.stringify({ client_email: "sa@p.iam.gserviceaccount.com", private_key: privateKey.export({ type: "pkcs8", format: "pem" }).toString() });
  };

  it("Search Console configured → searches ranked and stored alongside papers", async () => {
    vi.stubEnv("CRON_SECRET", "s3");
    vi.stubEnv("POSTHOG_PERSONAL_API_KEY", "test-key");
    vi.stubEnv("GOOGLE_SERVICE_ACCOUNT_JSON", sa());
    vi.stubGlobal("fetch", vi.fn(async (u: string, init: RequestInit) => {
      if (u.includes("posthog")) return posthog(init);
      if (u.includes("oauth2.googleapis.com")) return Response.json({ access_token: "t" });
      return Response.json({ rows: [{ keys: ["arxiv citation graph"], clicks: 7, impressions: 90, position: 5.1 }] });
    }));
    const store = memoryHighlights();
    setHighlightsStore(store);
    const r = await call("Bearer s3");
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ ok: true, searches: "ok", search_items: 1 });
    expect(store.value?.searches).toEqual([{ query: "arxiv citation graph", clicks: 7, prevClicks: 7, impressions: 90, position: 5.1, score: 7, isNew: false }]);
    expect(store.value?.papers.map((p) => p.key)).toEqual(["2605.15156"]);
  });

  it("S7: Search Console failure does not fail the run: papers stored, searches [] unavailable", async () => {
    vi.stubEnv("CRON_SECRET", "s3");
    vi.stubEnv("POSTHOG_PERSONAL_API_KEY", "test-key");
    vi.stubEnv("GOOGLE_SERVICE_ACCOUNT_JSON", sa());
    vi.stubGlobal("fetch", vi.fn(async (u: string, init: RequestInit) => (u.includes("posthog") ? posthog(init) : u.includes("oauth2") ? Response.json({ access_token: "t" }) : new Response("forbidden", { status: 403 }))));
    const store = memoryHighlights(stored);
    setHighlightsStore(store);
    const r = await call("Bearer s3");
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ ok: true, searches: "unavailable", searches_error: "searches_http" });
    expect(store.value).toMatchObject({ searchesStatus: "unavailable", searches: [] });
    expect(store.value?.papers.map((p) => p.key)).toEqual(["2605.15156"]);
  });

  it("no GOOGLE_SERVICE_ACCOUNT_JSON → searches off, Google never called", async () => {
    vi.stubEnv("CRON_SECRET", "s3");
    vi.stubEnv("POSTHOG_PERSONAL_API_KEY", "test-key");
    vi.stubEnv("GOOGLE_SERVICE_ACCOUNT_JSON", "");
    const f = vi.fn(async (_u: string, init: RequestInit) => posthog(init));
    vi.stubGlobal("fetch", f);
    const store = memoryHighlights();
    setHighlightsStore(store);
    expect(await (await call("Bearer s3")).json()).toMatchObject({ ok: true, searches: "off" });
    expect(f.mock.calls.every(([u]) => String(u).includes("posthog"))).toBe(true);
    expect(store.value?.searchesStatus).toBe("off");
  });

  it("PostHog failure → 502 and the previous payload is kept", async () => {
    vi.stubEnv("CRON_SECRET", "s3");
    vi.stubEnv("POSTHOG_PERSONAL_API_KEY", "test-key");
    vi.stubGlobal("fetch", vi.fn(async () => new Response("boom", { status: 500 })));
    const store = memoryHighlights(stored);
    setHighlightsStore(store);
    const r = await call("Bearer s3");
    expect(r.status).toBe(502);
    expect((await r.json()).error).toBe("refresh_http");
    expect(store.value).toEqual(stored);
  });

  it("no Blob store → 500 store_off", async () => {
    vi.stubEnv("CRON_SECRET", "s3");
    setHighlightsStore({ name: "off", get: async () => null, put: async () => {} });
    expect((await (await call("Bearer s3")).json()).error).toBe("store_off");
  });
});
