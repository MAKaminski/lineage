import { generateKeyPairSync, createVerify } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { buildRequest, DEFAULT_SITE_URL, isSearchRow, parseServiceAccount, queryUrl, runSearchConsole, SCOPE, SearchConsoleError, signJwt, TOKEN_URL, windows } from "./search-console";

const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const pem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
const SA = JSON.stringify({ type: "service_account", client_email: "lineage-gsc@proj.iam.gserviceaccount.com", private_key: pem.replace(/\n/g, "\\n") });
const env = { GOOGLE_SERVICE_ACCOUNT_JSON: SA };
const NOW = new Date("2026-12-08T06:00:00Z");

describe("MW.highlights.searchconsole", () => {
  it("parses the key file: raw JSON or base64, escaped newlines restored; missing fields → config error", () => {
    expect(parseServiceAccount(SA).private_key).toBe(pem);
    expect(parseServiceAccount(Buffer.from(SA).toString("base64")).client_email).toBe("lineage-gsc@proj.iam.gserviceaccount.com");
    expect(() => parseServiceAccount(undefined)).toThrow(SearchConsoleError);
    expect(() => parseServiceAccount("{}")).toThrow(/client_email/);
    expect(() => parseServiceAccount("not json")).toThrow(/not JSON/);
  });

  it("signs a verifiable RS256 JWT with the read-only scope and a 1 h expiry", () => {
    const jwt = signJwt(parseServiceAccount(SA), 1_000);
    const [h, c, sig] = jwt.split(".");
    expect(JSON.parse(Buffer.from(h, "base64url").toString())).toEqual({ alg: "RS256", typ: "JWT" });
    expect(JSON.parse(Buffer.from(c, "base64url").toString())).toEqual({ iss: "lineage-gsc@proj.iam.gserviceaccount.com", scope: SCOPE, aud: TOKEN_URL, iat: 1_000, exp: 4_600 });
    expect(createVerify("RSA-SHA256").update(`${h}.${c}`).verify(publicKey, Buffer.from(sig, "base64url"))).toBe(true);
    expect(SCOPE).toMatch(/webmasters\.readonly$/);
  });

  it("S4: this week = 7 days ending 3 days ago; last week = the 7 before", () => {
    expect(windows(NOW)).toEqual({ cur: { startDate: "2026-11-29", endDate: "2026-12-05" }, prev: { startDate: "2026-11-22", endDate: "2026-11-28" } });
    expect(buildRequest(windows(NOW).cur)).toEqual({ startDate: "2026-11-29", endDate: "2026-12-05", dimensions: ["query"], type: "web", aggregationType: "byProperty", rowLimit: 250 });
  });

  it("token exchange, then two fixed queries against the encoded property URL", async () => {
    const f = vi.fn(async (url: string, init: RequestInit) => {
      if (url === TOKEN_URL) return Response.json({ access_token: "ya29.test", expires_in: 3599 });
      const body = JSON.parse(String(init.body));
      return Response.json({ rows: body.startDate === "2026-11-29" ? [{ keys: ["arxiv citation graph"], clicks: 14, impressions: 310, ctr: 0.04, position: 6.2 }, { keys: [42], clicks: 1, impressions: 1, position: 1 }] : [] });
    });
    const r = await runSearchConsole(env, f as unknown as typeof fetch, NOW);
    expect(f).toHaveBeenCalledTimes(3);
    const [tokUrl, tokInit] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(tokUrl).toBe(TOKEN_URL);
    const form = new URLSearchParams(String(tokInit.body));
    expect(form.get("grant_type")).toBe("urn:ietf:params:oauth:grant-type:jwt-bearer");
    expect(form.get("assertion")?.split(".")).toHaveLength(3);
    const [qUrl, qInit] = f.mock.calls[1] as unknown as [string, RequestInit];
    expect(qUrl).toBe(queryUrl(DEFAULT_SITE_URL));
    expect(qUrl).toContain("https%3A%2F%2Flineage-graph.vercel.app%2F");
    expect((qInit.headers as Record<string, string>).Authorization).toBe("Bearer ya29.test");
    expect(r.cur).toEqual([["arxiv citation graph", 14, 310, 6.2]]); // the non-string key row is dropped
    expect(r.prev).toEqual([]);
  });

  it("no rows in the window is a valid empty answer", async () => {
    const f = async (url: string) => (url === TOKEN_URL ? Response.json({ access_token: "t" }) : Response.json({ responseAggregationType: "byProperty" }));
    expect((await runSearchConsole(env, f as unknown as typeof fetch, NOW)).cur).toEqual([]);
  });

  it("typed errors: config, auth, http (403 = not a user on the property), shape, timeout", async () => {
    const tokenOk = (q: () => Response) => (async (url: string) => (url === TOKEN_URL ? Response.json({ access_token: "t" }) : q())) as unknown as typeof fetch;
    await expect(runSearchConsole({}, vi.fn() as unknown as typeof fetch, NOW)).rejects.toMatchObject({ kind: "config" });
    await expect(runSearchConsole(env, (async () => new Response("bad", { status: 400 })) as typeof fetch, NOW)).rejects.toMatchObject({ kind: "auth" });
    await expect(runSearchConsole(env, (async () => Response.json({})) as typeof fetch, NOW)).rejects.toMatchObject({ kind: "auth" });
    await expect(runSearchConsole(env, tokenOk(() => new Response("forbidden", { status: 403 })), NOW)).rejects.toMatchObject({ kind: "http" });
    await expect(runSearchConsole(env, tokenOk(() => Response.json({ rows: "nope" })), NOW)).rejects.toMatchObject({ kind: "shape" });
    await expect(runSearchConsole(env, (async () => { throw new Error("abort"); }) as typeof fetch, NOW)).rejects.toMatchObject({ kind: "timeout" });
  });

  it("isSearchRow guards the row shape", () => {
    expect(isSearchRow(["q", 3, 10, 2.5])).toBe(true);
    expect(isSearchRow(["q", 1.5, 10, 2.5])).toBe(false);
    expect(isSearchRow(["q", 3, -1, 2.5])).toBe(false);
    expect(isSearchRow(["q", 3, 10, NaN])).toBe(false);
    expect(isSearchRow([null, 3, 10, 1])).toBe(false);
  });
});
