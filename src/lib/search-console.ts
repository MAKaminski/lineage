import { createSign } from "node:crypto";

/**
 * MW.highlights.searchconsole — the only code that reads Google Search Console (ADR 0014). Called by the daily cron,
 * never on the request path. Service-account auth (S1): sign one RS256 JWT, exchange it for a 1 h token, then two
 * fixed searchAnalytics.query calls (this week, last week). No caller can change the request (S4).
 */

/** [query, clicks, impressions, position] for one window. */
export type SearchRow = [query: string, clicks: number, impressions: number, position: number];

export const DEFAULT_SITE_URL = "https://lineage-graph.vercel.app/";
export const SCOPE = "https://www.googleapis.com/auth/webmasters.readonly";
export const TOKEN_URL = "https://oauth2.googleapis.com/token";
/** Search Console data lands 2–3 days late (S4). */
export const LAG_DAYS = 3;
export const WINDOW_DAYS = 7;
export const ROW_LIMIT = 250;

export class SearchConsoleError extends Error {
  constructor(public kind: "config" | "auth" | "timeout" | "http" | "shape", message: string) { super(message); }
}

export type GscEnv = Partial<Record<"GOOGLE_SERVICE_ACCOUNT_JSON" | "GSC_SITE_URL", string>> & Record<string, string | undefined>;

interface ServiceAccount { client_email: string; private_key: string }

/** True when the cron should call Search Console at all (S7: absent → searchesStatus "off"). */
export const searchConsoleConfigured = (env: GscEnv = process.env) => !!env.GOOGLE_SERVICE_ACCOUNT_JSON;

export function parseServiceAccount(raw: string | undefined): ServiceAccount {
  if (!raw) throw new SearchConsoleError("config", "GOOGLE_SERVICE_ACCOUNT_JSON is not set");
  let j: unknown;
  try {
    j = JSON.parse(raw.trim().startsWith("{") ? raw : Buffer.from(raw, "base64").toString("utf8"));
  } catch {
    throw new SearchConsoleError("config", "GOOGLE_SERVICE_ACCOUNT_JSON is not JSON (or base64 of JSON)");
  }
  const sa = j as Partial<ServiceAccount>;
  if (typeof sa.client_email !== "string" || typeof sa.private_key !== "string")
    throw new SearchConsoleError("config", "GOOGLE_SERVICE_ACCOUNT_JSON needs client_email and private_key");
  return { client_email: sa.client_email, private_key: sa.private_key.replace(/\\n/g, "\n") };
}

const b64url = (s: string | Buffer) => Buffer.from(s).toString("base64url");

/** RS256 JWT for the OAuth 2.0 JWT-bearer grant. */
export function signJwt(sa: ServiceAccount, nowSec: number): string {
  const head = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claims = b64url(JSON.stringify({ iss: sa.client_email, scope: SCOPE, aud: TOKEN_URL, iat: nowSec, exp: nowSec + 3600 }));
  const sig = createSign("RSA-SHA256").update(`${head}.${claims}`).sign(sa.private_key);
  return `${head}.${claims}.${b64url(sig)}`;
}

const day = (d: Date, minus: number) => new Date(d.getTime() - minus * 86_400_000).toISOString().slice(0, 10);

/** S4: cur = 7 days ending LAG_DAYS ago; prev = the 7 days before that. Dates are UTC calendar days. */
export function windows(now: Date) {
  return {
    cur: { startDate: day(now, LAG_DAYS + WINDOW_DAYS - 1), endDate: day(now, LAG_DAYS) },
    prev: { startDate: day(now, LAG_DAYS + 2 * WINDOW_DAYS - 1), endDate: day(now, LAG_DAYS + WINDOW_DAYS) },
  };
}

export function buildRequest(w: { startDate: string; endDate: string }) {
  return { ...w, dimensions: ["query"], type: "web", aggregationType: "byProperty", rowLimit: ROW_LIMIT };
}

export const queryUrl = (siteUrl: string) => `https://searchconsole.googleapis.com/webmasters/v3/sites/${encodeURIComponent(siteUrl)}/searchAnalytics/query`;

export function isSearchRow(r: unknown): r is SearchRow {
  return Array.isArray(r) && typeof r[0] === "string" && Number.isInteger(r[1]) && (r[1] as number) >= 0 && Number.isInteger(r[2]) && (r[2] as number) >= 0 && typeof r[3] === "number" && Number.isFinite(r[3]);
}

export interface SearchResult { cur: SearchRow[]; prev: SearchRow[]; ms: number; window: ReturnType<typeof windows> }

/** One cron run: token + 2 queries. Timeout per call 20 s, no retry (tomorrow's run is the retry). */
export async function runSearchConsole(env: GscEnv = process.env, fetchImpl: typeof fetch = fetch, now = new Date(), timeoutMs = 20_000): Promise<SearchResult> {
  const sa = parseServiceAccount(env.GOOGLE_SERVICE_ACCOUNT_JSON);
  const siteUrl = env.GSC_SITE_URL || DEFAULT_SITE_URL;
  const t0 = Date.now();
  const call = async (url: string, init: RequestInit, what: string) => {
    try {
      return await fetchImpl(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
    } catch (e) {
      throw new SearchConsoleError("timeout", `Search Console ${what} failed: ${String(e)}`);
    }
  };

  const tok = await call(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: signJwt(sa, Math.floor(now.getTime() / 1000)) }).toString(),
  }, "token");
  if (!tok.ok) throw new SearchConsoleError("auth", `Search Console token → HTTP ${tok.status}`);
  const accessToken = ((await tok.json()) as { access_token?: unknown }).access_token;
  if (typeof accessToken !== "string") throw new SearchConsoleError("auth", "Search Console token: no access_token");

  const w = windows(now);
  const one = async (which: "cur" | "prev"): Promise<SearchRow[]> => {
    const res = await call(queryUrl(siteUrl), {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
      body: JSON.stringify(buildRequest(w[which])),
    }, `query ${which}`);
    // 403 = the service account is not a user on this property; 404 = property not found / not verified.
    if (!res.ok) throw new SearchConsoleError("http", `Search Console query ${which} → HTTP ${res.status}`);
    const body = (await res.json()) as { rows?: unknown };
    if (body.rows === undefined) return []; // no data in the window is a valid answer
    if (!Array.isArray(body.rows)) throw new SearchConsoleError("shape", `Search Console query ${which}: rows is not an array`);
    return body.rows
      .map((r) => {
        const x = r as { keys?: unknown[]; clicks?: unknown; impressions?: unknown; position?: unknown };
        return [x.keys?.[0], x.clicks, x.impressions, x.position];
      })
      .filter(isSearchRow);
  };
  const [cur, prev] = await Promise.all([one("cur"), one("prev")]);
  return { cur, prev, ms: Date.now() - t0, window: w };
}
