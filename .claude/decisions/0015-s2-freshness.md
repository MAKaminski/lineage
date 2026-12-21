# ADR 0015 — Keep every Semantic Scholar answer; 90-day freshness

Date: 2026-12-21 · Status: accepted · Asked for by Michael 2026-12-21 ("Semantic Scholar is rate limiting… every time you run Semantic Scholar and you get a payload back… we're saving that information… TTL… call it 90 days").

## Context
ADR 0002 stores complete bundles forever, so a stored paper already costs 0 S2 calls. Four answers were not kept and were re-asked on every CDN miss (every view after a deploy purges the CDN):

| Leak | Before | S2 calls per CDN miss |
|---|---|---|
| Paper S2 hasn't indexed (e.g. 2612.30145, whose brief page and live-strip link send traffic) | 404 cached 1 h in the CDN only | 1 |
| DOI → paper id | resolved on every request | 1 |
| Zero-reference scrape | not saved | 2 |
| Lanes scrape (batch throttled) | not saved | 2–5 (retries) |

## Decisions
| # | Decision | Why |
|---|---|---|
| F1 | **Every S2 answer is kept in Blob with the time it came back** (`fetchedAt` on bundles; `memo/v1/doi/*`, `memo/v1/miss/*`) | Ask once, serve many; Blob outlives CDN purges on deploy |
| F2 | **Freshness windows**: complete bundle 90 d, DOI → id 90 d, 0 refs 1 d, not found 1 d, lanes 1 h | 90 d is Michael's rule for real data. The short windows are only for answers that mean "S2 isn't finished yet": a not-yet-indexed paper or an unparsed bibliography fills in within days, and a 90-day wait there would freeze a blank page |
| F3 | **Stale-if-error**: past its window, if S2 errors or returns a worse (incomplete) answer, serve the stored one | An old answer beats a 503; a throttled re-scrape never overwrites a complete bundle |
| F4 | Bundles saved before this ADR carry no `fetchedAt`: the Blob upload time stands in | No migration; the oldest (2026-12-01) re-scrape after 2027-03-01 |

## Effect
A complete paper costs ≤ 2 S2 calls per 90 days regardless of views. A paper S2 lacks costs ≤ 1 call per day instead of 1 per CDN miss.

## Not done
- E1: background refresh (re-scrape stale papers from a cron) instead of on view.
- E2: the same pattern for OpenAlex (author timelines are CDN-cached only).
