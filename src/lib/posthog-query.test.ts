import { describe, expect, it, vi } from "vitest";
import { APP_FILTER, buildQuery, isRow, PostHogQueryError, runQuery } from "./posthog-query";

const KINDS = ["paper", "author", "repo"] as const;
const cfg = { POSTHOG_PERSONAL_API_KEY: "test-key" };

describe("MW.highlights.query", () => {
  it.each(KINDS)("%s query always filters to app = 'lineage' and to one fixed event", (k) => {
    const q = buildQuery(k);
    expect(q).toContain(APP_FILTER);
    expect(q.match(/event = '[a-z_]+'/g)).toHaveLength(1);
    expect(q).toContain("INTERVAL 14 DAY");
  });

  it("posts a HogQLQuery to the project query endpoint with a bearer key", async () => {
    const f = vi.fn(async () => Response.json({ results: [["1706.03762", "Attention", 3, 1, 5]] }));
    const r = await runQuery("paper", { ...cfg, POSTHOG_PROJECT_ID: "42" }, f as unknown as typeof fetch);
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://us.posthog.com/api/projects/42/query/");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer test-key");
    const body = JSON.parse(String(init.body));
    expect(body.query.kind).toBe("HogQLQuery");
    expect(body.query.query).toBe(buildQuery("paper"));
    expect(r.rows).toEqual([["1706.03762", "Attention", 3, 1, 5]]);
  });

  it("drops malformed rows", () => {
    expect(isRow(["k", null, 1, 0, 1])).toBe(true);
    expect(isRow(["k", null, -1, 0, 1])).toBe(false);
    expect(isRow([1, null, 1, 0, 1])).toBe(false);
    expect(isRow(["k", null, 1.5, 0, 1])).toBe(false);
    expect(isRow("k")).toBe(false);
  });

  it("typed errors: no key, HTTP error, bad shape, network/timeout", async () => {
    await expect(runQuery("paper", {}, vi.fn() as unknown as typeof fetch)).rejects.toMatchObject({ kind: "config" });
    await expect(runQuery("paper", cfg, (async () => new Response("no", { status: 403 })) as typeof fetch)).rejects.toMatchObject({ kind: "http" });
    await expect(runQuery("paper", cfg, (async () => Response.json({ nope: 1 })) as typeof fetch)).rejects.toMatchObject({ kind: "shape" });
    await expect(runQuery("paper", cfg, (async () => { throw new Error("abort"); }) as typeof fetch)).rejects.toBeInstanceOf(PostHogQueryError);
  });
});
