# Changelog

Lineage uses [semantic versioning](https://semver.org). The **stable version** is the newest `vX.Y.Z` release on GitHub ([releases](https://github.com/MAKaminski/lineage/releases/latest)); `main` is what is live at https://lineage-graph.vercel.app and can be ahead of it.

- **Major**: a public contract breaks: an MCP tool's name or input, the `/api/*` JSON shape, a URL that stops resolving, or a required env var is added.
- **Minor**: a new feature, route, command or MCP tool.
- **Patch**: fixes, dependency bumps, docs.

How to cut a release: bump `version` in `package.json`, add a section here (with **Deploy notes**), merge, then tag the merge commit `vX.Y.Z` and publish a GitHub release whose body is that section. Other tags (e.g. `intent-backfill-v1`) are data/model artifacts, not app versions. See [ADR 0012](.claude/decisions/0012-versioned-releases.md).

## [Unreleased]

### Changed
- Home-page tour now embeds the new 46-second YouTube cut (`f6DvCg05rsU`) with the Brief and live-strip scenes.
- Tour video re-cut with two new scenes (the Brief on NuFormer 2.0; the live strip and `/briefs`). Recorder fixed for the renamed search box.
- `/briefs` and the live strip no longer miss briefs written seconds apart: the index heals itself from the stored briefs on read (ADR 0014 B11a).
- **Semantic Scholar is asked once, then remembered** (ADR 0015): every answer is kept in Blob with its time. Complete papers refresh after 90 days; a paper S2 hasn't indexed, a DOI lookup, a 0-reference or throttled scrape are no longer re-asked on every view. If S2 errors on a refresh, the stored graph is served instead.

### Added
- **Determined** (ADR 0017): every brief now ends its findings with the paper's conclusions as logic, one per row: "A better than B, F1: 0.79 vs 0.85". Rows whose numbers aren't in the paper, or contradict the claim, are dropped by rule. Older briefs are rewritten once, in the background, on their next view.
- **Full author names** under the title ("Rubal Gajbhiye", not "Gajbhiye"). First names Semantic Scholar shortens are filled in from OpenAlex.
- **Briefs for papers that are not on arXiv** (ADR 0016): the full text now also comes from medRxiv, bioRxiv and PubMed Central. When only an abstract is open, the brief is written from that and says so.
- **medRxiv and bioRxiv links** work in the command bar, ⌘K, CLI, API and MCP: any page or PDF link (`medrxiv.org/content/10.64898/…v1.full.pdf`) opens the paper by its DOI, with the version and view suffix dropped.
- **All briefs** at `/briefs` (header + footer + ⌘K), `GET /api/briefs`, MCP `briefs_list`; and a **live strip** on the home page showing the last 5 papers someone briefed, refreshed every 30 s. Briefs written before a table-cleanup change are re-parsed for $0 on their next view (ADR 0014 B11–B13).
- **Brief** (ADR 0014): every arXiv paper now gets a Bottom line — **Purpose** (what the authors set out to prove), **Discovered** (findings with their printed numbers), **Dollars** (worked math with labeled assumptions) — then headline-metric bars, flow, benefits & costs, and the paper's tables. New `brief` tab (shortcut `4`), a Purpose strip above every tab, `GET /api/brief/[id]`, MCP tool `paper_brief`, and Export JSON now includes the brief. Works for papers Semantic Scholar hasn't indexed yet.
- **Trending this week** (`/#trending`, ADR 0013): the papers, authors and repos people looked up on Lineage over the last 7 days, ranked by Tier 0 rules (score = people + rise vs last week; ≥ 2 people; top 5). Only lookups that opened a real record count; typed text is never logged or shown.
- The same payload for other platforms: `GET /api/highlights` (CORS `*`, includes `post` and `postShort` ≤ 280 chars), CLI `lineage highlights list [--post] [--json]`, MCP tool `highlights_list`, ⌘K "Trending on Lineage".
- `paper_viewed` now carries `title`; `author_timeline_viewed` carries `author_name` (the OpenAlex name of the resolved record).

### Deploy notes
- Brief (ADR 0014): no new key. The model is called through Vercel AI Gateway with the deployment's OIDC token (the same identity Blob uses) and billed to the team's AI Gateway credits. Optional `BRIEF_DAILY_USD` (default `1`) and `BRIEF_MODEL` (default `anthropic/claude-sonnet-5.5`); `ANTHROPIC_API_KEY` or `AI_GATEWAY_API_KEY`, if ever set, take precedence. Smoke test: `curl https://lineage-graph.vercel.app/api/brief/2612.13142` (first call ~30–40 s, then instant).
- New env vars (production): `POSTHOG_PERSONAL_API_KEY` (personal key, scope `query:read`), `CRON_SECRET` (any long random string; Vercel sends it to the cron). Optional `POSTHOG_PROJECT_ID` (default 199170). Neither is read on the request path.
- `vercel.json` adds one cron: `/api/cron/highlights` daily at 06:00 UTC (Hobby allows daily). Needs the Blob store already connected (ADR 0002).
- Until the first cron run, `/` shows "Trending fills in once the daily job has run." and `/api/highlights` returns `status: "off"`.
- Smoke test: Vercel → Cron Jobs → "Run" on the job, check the `highlights_refreshed` log line, then `curl https://lineage-graph.vercel.app/api/highlights`.
- Rollback: revert the PR; the Blob object `highlights/v1.json` is harmless if left behind.

## [1.0.0] — 2026-12-07

The first stable version: the build that launched on Product Hunt on 2026-12-05, plus analytics, the /publish guide and the minimatch fix.

### What's in it
| Area | Feature | Since |
|---|---|---|
| Paper graph | `arxiv.org/abs/<id>` → `/abs/<id>`: references drawn as `git log --graph` idea branches, with **blame** (who the ideas trace back to) and **stakes** (each branch's share, HHI); OpenAlex fallback when Semantic Scholar has no references | MVP, #2 |
| Paper graph | Checkout by DOI (`/doi/…`) or Semantic Scholar id; merges and merge-base between two papers; junk references skipped; detached refs recovered by exact title | #11, #13, #14 |
| Authors | `/author/<id>`: type a name, get that person's works by year (OpenAlex) | #3 |
| Repos | `/repo/<owner>/<name>`: the papers a GitHub repo cites, plus `~word/` topic branches | #8 |
| MCP | Remote MCP server at `/mcp` (read-only, no sign-in): `paper_map`, `paper_blame`, `paper_stakes`, `paper_merges`, `author_search`, `author_timeline`, `repo_map`; graph drawn in-chat as an MCP App | #7 |
| Publish | `/publish`: free "post your paper" guide: venue chooser, 11-step checklist, arXiv metadata checker, endorsement email, next-cutoff countdown | #16 |
| Analytics | PostHog product analytics (page views, every command run, MCP tool calls), tagged `app=lineage` | #16 |
| Storage | Scraped papers kept in private Vercel Blob; 1-day CDN cache | #1 |
| Security | minimatch pinned ≥ 11.0.10 (Dependabot #3, dev-only); `pnpm audit` clean | #17 |

No AI model runs on the request path: every number is a rule (points = 1 + 2·influential + 1·methodology).

### Deploy notes
**Runtime.** Next.js 16 on Vercel (Node.js runtime, Fluid Compute). `engines.node` is `>=24`; pnpm `11.22.0` (`packageManager`). Vercel uses `pnpm install --frozen-lockfile` and `pnpm build` (`vercel.json`). The build first runs `scripts/mcp-assets.mjs` to bundle the MCP App; a build without that step serves a blank in-chat graph.

**Environment variables.** None is required to boot; each missing one turns a feature down, not off the site.

| Variable | Scope | Effect when absent |
|---|---|---|
| `OPENALEX_API_KEY` | server | OpenAlex fallback and author timelines don't work on Vercel. **Set it in production** (free at openalex.org/settings/api-key). |
| `S2_API_KEY` | server | Semantic Scholar shared public pool, with retry and backoff; new papers are slower and can hit the 503 "busy, retrying" screen under load |
| `BLOB_READ_WRITE_TOKEN` or a connected Blob store | server | Long storage off: every cold paper is re-scraped |
| `GITHUB_TOKEN` | server | `repo_map` uses GitHub's unauthenticated limit (60 requests/hour per IP) |
| `NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN`, `NEXT_PUBLIC_POSTHOG_HOST` | build-time (public) | Analytics is a no-op. `NEXT_PUBLIC_*` values are inlined at build: **redeploy after changing them** |
| `NEXT_PUBLIC_SITE_URL` | build-time (public) | Defaults to `https://lineage-graph.vercel.app`; set it on a fork or custom domain so OG images and canonical links point at you |
| `S2_BASE_URL`, `OPENALEX_BASE_URL` | server | Defaults to the public APIs; override only for tests or a proxy |

**Function limits.** `/api/graph` and `/api/author` cap at 25 s, `/api/author/search` at 15 s, `/mcp` and `/api/repo` at 60 s (`repo_map` builds up to 8 graphs within a 40 s budget). Successful API responses are CDN-cached for 1 day (`s-maxage=86400`, stale-while-revalidate 7 days).

**Analytics.** Browser events go through the `/ingest` rewrite to PostHog US (see `next.config.ts`); keep `skipTrailingSlashRedirect: true` or ingestion breaks. PostHog project 199170 is shared with other apps: filter on `app=lineage` (dashboard "Lineage usage"). MCP calls are sent personless after the response, adding 0 ms.

**No rate-limit rule** is configured (ADR 0005); stored papers and the CDN absorb repeat traffic.

**Smoke test after deploy.**
```bash
curl -s -o /dev/null -w "%{http_code}\n" https://lineage-graph.vercel.app/abs/1706.03762
```
```bash
curl -s -o /dev/null -w "%{http_code}\n" https://lineage-graph.vercel.app/publish
```
Both should print `200`; then open `/abs/1706.03762` and check the graph draws and ⌘K opens.

**Rollback.** Promote the previous production deployment in Vercel (Deployments → ⋯ → Promote) or redeploy the previous tag. No database migrations exist; Blob entries are versioned by key, so rolling back is safe.

### Known limits
- Papers Semantic Scholar has no references for fall back to OpenAlex; some still show few branches.
- The first view of a never-seen paper can take several seconds (live scrape); repeat views are cached.
- Analytics has no consent banner; it stores no names or emails, and Lineage has no accounts.

[1.0.0]: https://github.com/MAKaminski/lineage/releases/tag/v1.0.0
