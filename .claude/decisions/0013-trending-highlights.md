# ADR 0013 — Trending highlights from our own lookup events (2026-12-08)

**Status:** accepted · Asked for by Michael 2026-12-08.

## Context
People find tools like this by searching for what it does ("arxiv citation graph", "paper lineage visualization"), not for its name. The ask: work out what people are looking up, show it as a highlights section on `/`, and expose the same highlights so Lineage's posts on other platforms can include them. Build it in-house, cheapest reliable source first.

## Data source
| Candidate | Owned | Counts repeat views | Cost | Verdict |
|---|---|---|---|---|
| PostHog events Lineage already sends (ADR 0011): `paper_viewed`, `author_timeline_viewed`, `repo_mapped`. Client-side, so CDN hits count too | yes | yes | $0 (1 query run a day) | **used** |
| Blob `bundles/v1/*` listing (ADR 0002) | yes | no, first scrape only | $0 | rejected: no repeat counts |
| Vercel runtime logs | yes | no, CDN hits never reach the function; Hobby keeps 1 h | $0 | rejected |
| Google Search Console: the search-engine queries that bring people to the site | yes, as site owner | n/a | $0, but needs domain verification and OAuth | **follow-up**: it is the only source of queries like "arxiv citation graph" |
| Paid SEO / keyword APIs, outside vendors | no | n/a | paid | rejected |

## Decisions
| # | Decision | Why |
|---|---|---|
| H1 | **Rank only lookups that resolved to a real record**: papers (`paper_viewed.paper_key`), authors (`author_timeline_viewed.author_id`), repos (`repo_mapped.repo`). Free text typed into the command bar is **never logged or shown** | Anyone can open private windows and type anything. Anonymous PostHog ids are not people, so a "3 people" floor does not stop a string from reaching the public home page. A resolved record is public metadata (title, OpenAlex name, GitHub repo) |
| H2 | **PostHog stays off the request path.** A daily Vercel Cron (`/api/cron/highlights`, 06:00 UTC) runs one HogQL query per kind and writes `highlights/v1.json` to the existing private Blob store. `/` and `/api/highlights` read Blob only | Keeps the hard rule "one runtime upstream (Semantic Scholar)" for visitors. The new secret (`POSTHOG_PERSONAL_API_KEY`) is read only by the cron |
| H3 | **Ranking is Tier 0**: score = people this week + max(0, people this week − people last week). Ties are broken by views, then key. Each list needs ≥ 2 people, top 5 shown, counts labelled approximate (ad blockers) | Explainable, like blame. The floor keeps one person's own lookups from being broadcast |
| H4 | **One query builder** (`src/lib/posthog-query.ts`). No free-form HogQL, and every query is filtered on `properties.app = 'lineage'`, which a test checks | Project 199170 is shared with other apps (ADR 0011). The key can read all of them, so the code must never ask for anything else |
| H5 | Keys are validated again before display (`parsePaper`, `^A\d+$`, `parseRepo`). A row that fails is dropped | Event properties are client-sent and untrusted |
| H6 | One payload (`Highlights`, zod) serves the page, `GET /api/highlights`, CLI `lineage highlights list`, MCP `highlights_list`, and posts on other platforms (`post`, `postShort` ≤ 280 chars) | One registry, one shape |
| H7 | `/` is ISR (revalidates hourly) and imports the reader directly. The API is cached `s-maxage=3600, swr=86400`; `unavailable` is cached 5 min | One Blob read an hour at most |
| H8 | Sources: `blob` when a store is connected, `fixture` only when `HIGHLIGHTS_SOURCE=fixture` (local dev, tests), otherwise `off` (empty state). Each source is chosen explicitly; there is no silent fallback between them | Same pattern as `defaultStore` (ADR 0002 L7) |

## Rejected
- *Logging command-bar text (`search_submitted`)*: see H1. The plan-critic's attack: three private windows plus one offensive string would put that string on `/`.
- *Querying PostHog at request time*: it would add a second runtime upstream and a request-path secret (H2).

## Not done
- Search Console ingestion (see the table above).
- A Lineage-only PostHog project, which would scope the read key to Lineage. Until then H4 is the guard.
- The real PostHog query time is still unmeasured. The cron allows 30 s per query; record the first run's `ms` in the envelope.
