import type { HighlightKind } from "./schema";

/**
 * MW.highlights.query — the only code that reads PostHog (ADR 0013 H2, H4). Called by the daily cron, never on the request path.
 * One fixed HogQL query per kind; no caller can pass its own SQL. Every query filters on properties.app = 'lineage'
 * because project 199170 is shared with other apps and the personal key can read all of them.
 */

/** Columns every query returns, in this order. */
export type Row = [key: string, label: string | null, curPeople: number, prevPeople: number, curViews: number];

const SPEC: Record<HighlightKind, { event: string; key: string; label: string }> = {
  paper: { event: "paper_viewed", key: "properties.paper_key", label: "properties.title" },
  author: { event: "author_timeline_viewed", key: "properties.author_id", label: "properties.author_name" },
  repo: { event: "repo_mapped", key: "properties.repo", label: "properties.repo" },
};

export const APP_FILTER = "properties.app = 'lineage'";

export function buildQuery(kind: HighlightKind): string {
  const s = SPEC[kind];
  return [
    `SELECT ${s.key} AS key, any(${s.label}) AS label,`,
    `  uniqIf(distinct_id, timestamp >= now() - INTERVAL 7 DAY) AS cur_people,`,
    `  uniqIf(distinct_id, timestamp < now() - INTERVAL 7 DAY) AS prev_people,`,
    `  countIf(timestamp >= now() - INTERVAL 7 DAY) AS cur_views`,
    `FROM events`,
    `WHERE event = '${s.event}' AND ${APP_FILTER} AND timestamp >= now() - INTERVAL 14 DAY AND ${s.key} IS NOT NULL`,
    `GROUP BY key`,
    `ORDER BY cur_people DESC, cur_views DESC`,
    `LIMIT 100`,
  ].join("\n");
}

export class PostHogQueryError extends Error {
  constructor(public kind: "config" | "timeout" | "http" | "shape", message: string) { super(message); }
}

export type QueryEnv = Partial<Record<"POSTHOG_PERSONAL_API_KEY" | "POSTHOG_PROJECT_ID" | "POSTHOG_API_HOST", string>> & Record<string, string | undefined>;

export interface QueryResult { kind: HighlightKind; rows: Row[]; ms: number }

/** Runs one kind's query. Timeout 30 s (cron, not a user path), no retry: tomorrow's run is the retry. */
export async function runQuery(kind: HighlightKind, env: QueryEnv = process.env, fetchImpl: typeof fetch = fetch, timeoutMs = 30_000): Promise<QueryResult> {
  const key = env.POSTHOG_PERSONAL_API_KEY;
  if (!key) throw new PostHogQueryError("config", "POSTHOG_PERSONAL_API_KEY is not set");
  const project = env.POSTHOG_PROJECT_ID ?? "199170";
  const host = (env.POSTHOG_API_HOST ?? "https://us.posthog.com").replace(/\/$/, "");
  const t0 = Date.now();
  let res: Response;
  try {
    res = await fetchImpl(`${host}/api/projects/${project}/query/`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
      body: JSON.stringify({ query: { kind: "HogQLQuery", query: buildQuery(kind) }, name: `lineage highlights ${kind}` }),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (e) {
    throw new PostHogQueryError("timeout", `PostHog query ${kind} failed: ${String(e)}`);
  }
  if (!res.ok) throw new PostHogQueryError("http", `PostHog query ${kind} → HTTP ${res.status}`);
  const body = (await res.json()) as { results?: unknown };
  if (!Array.isArray(body.results)) throw new PostHogQueryError("shape", `PostHog query ${kind}: no results array`);
  return { kind, rows: body.results.filter(isRow), ms: Date.now() - t0 };
}

export function isRow(r: unknown): r is Row {
  return Array.isArray(r) && r.length >= 5 && typeof r[0] === "string" && (r[1] === null || typeof r[1] === "string") && [r[2], r[3], r[4]].every((n) => Number.isInteger(n) && (n as number) >= 0);
}
