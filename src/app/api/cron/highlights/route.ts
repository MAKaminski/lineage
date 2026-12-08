import { build, getHighlightsStore, searchesOff, type Rows, type SearchInput } from "@/lib/highlights";
import { PostHogQueryError, runQuery } from "@/lib/posthog-query";
import { runSearchConsole, SearchConsoleError, searchConsoleConfigured } from "@/lib/search-console";

/**
 * ADR 0014 S7: Search Console is a second, independent upstream. Not configured → "off"; failed → "unavailable"
 * with an empty list. It never fails the run, so it cannot take papers/authors/repos down with it.
 */
async function searchInput(): Promise<{ input: SearchInput; ms: number | null; error: string | null }> {
  if (!searchConsoleConfigured()) return { input: searchesOff, ms: null, error: null };
  try {
    const r = await runSearchConsole();
    return { input: { status: "ok", cur: r.cur, prev: r.prev }, ms: r.ms, error: null };
  } catch (e) {
    const kind = e instanceof SearchConsoleError ? e.kind : "unknown";
    console.error(JSON.stringify({ event: "highlights_searches_error", kind, error: String(e) }));
    return { input: { status: "unavailable", cur: [], prev: [] }, ms: null, error: `searches_${kind}` };
  }
}

/**
 * GET /api/cron/highlights — MW.highlights.refresh (ADR 0013 H2). Vercel Cron, daily 06:00 UTC.
 * Queries PostHog (3 fixed queries) and Search Console (ADR 0014) in parallel, ranks with Tier 0 rules,
 * overwrites highlights/v1.json in Blob.
 * Auth: Vercel sends `Authorization: Bearer $CRON_SECRET`. No CRON_SECRET → 500, so the route is never open.
 */
export const maxDuration = 60;

export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return Response.json({ ok: false, error: "cron_not_configured", message: "CRON_SECRET is not set" }, { status: 500 });
  if (req.headers.get("authorization") !== `Bearer ${secret}`) return Response.json({ ok: false, error: "unauthorized" }, { status: 401 });
  const store = getHighlightsStore();
  if (store.name === "off") return Response.json({ ok: false, error: "store_off", message: "No Blob store connected" }, { status: 500 });
  try {
    const gsc = searchInput(); // started first so it overlaps the PostHog queries; never rejects
    const [paper, author, repo] = await Promise.all([runQuery("paper"), runQuery("author"), runQuery("repo")]);
    const search = await gsc;
    const rows: Rows = { paper: paper.rows, author: author.rows, repo: repo.rows };
    const h = build(rows, "blob", new Date().toISOString(), search.input);
    await store.put(h);
    const log = {
      event: "highlights_refreshed", status: h.status, papers: h.papers.length, authors: h.authors.length, repos: h.repos.length,
      searches: h.searchesStatus, search_items: h.searches.length, ...(search.error ? { searches_error: search.error } : {}),
      query_ms: { paper: paper.ms, author: author.ms, repo: repo.ms }, searches_ms: search.ms,
    };
    console.log(JSON.stringify(log));
    return Response.json({ ok: true, ...log });
  } catch (e) {
    const kind = e instanceof PostHogQueryError ? e.kind : "store";
    console.error(JSON.stringify({ event: "highlights_refresh_error", kind, error: String(e) }));
    // The previous payload stays in Blob, so the page keeps showing yesterday's highlights.
    return Response.json({ ok: false, error: `refresh_${kind}`, message: e instanceof Error ? e.message : String(e) }, { status: 502 });
  }
}
