# ADR 0002 — Long storage + 1-day cache for scraped papers

Date: 2026-12-01 · Status: accepted · Asked for by Michael 2026-12-01.

## Context
ADR 0001 kept no store: the CDN cache (30 d) was the only copy of a built graph. Vercel purges the CDN on every deploy, so every deploy re-scraped every paper from Semantic Scholar (2 calls each, keyless pool 44% 429 rate). Ask: when a URL comes in, scrape it once if we have never seen it, keep it in long storage, and serve repeats from cache (about a day if caching costs nothing).

## Decisions
| # | Decision | Why |
|---|---|---|
| L1 | **Long storage = private Vercel Blob**, one object per paper at `bundles/v1/{arxivId}.json`, kept forever, overwritten on re-scrape | Write-once, read-by-key, ~27 KB gzip each: an object store fits; Postgres (Neon) adds a connection and a schema for no query we run. Private, because D17 forbids redistributing raw S2 responses |
| L2 | **Store the `RawBundle`, not the `Graph`** | The Graph is re-derived by Tier 0 rules in ~5 ms, so changing branch/rank rules never needs a re-scrape |
| L3 | Request order: seed → Blob → scrape S2 → save → respond | "Check if it exists; if it doesn't, pull it" |
| L4 | **Not saved**: lanes-mode scrapes (ref edges missing) and zero-reference scrapes | Both are incomplete; saving would freeze them. Found on 2609.00006 (2026-12-01): S2 indexed it with 0 references, and the live site was caching that empty graph for 30 days |
| L5 | **CDN cache 1 d + 7 d swr** (was 30 d); zero-reference graphs 1 h | Michael's ask. With Blob behind it, a miss costs 1 invocation + 1 Blob read, not a scrape |
| L6 | Blob outage → treated as a miss (scrape, still 200), logged `store_error` | The scrape is the source of truth; storage is an optimisation |
| L7 | Store is on only when connected (`BLOB_READ_WRITE_TOKEN` or `BLOB_STORE_ID`); off locally and in tests | No mocks of Blob in the app; tests inject `memoryStore` |

## Rejected / pushed back
- *"Reduce caching when usage increases."* Inverted: CDN hits are free (not invocations, not Blob reads), so more traffic is the reason to cache longer. Revisit the TTL only if graphs need to refresh faster (e.g. new S2 references), not for cost.
- *Pulling from storage on every request with no cache.* Costs 1 invocation + 1 Blob get per view for no freshness gain.

## Not done
Scheduled re-scrape of stored papers (S2 adds citation contexts over time) — E-rung, add when a stale graph is reported.
