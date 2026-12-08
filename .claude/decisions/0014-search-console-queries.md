# ADR 0014 — Search Console queries as a fourth trending list (2026-12-08)

**Status:** accepted · Asked for by Michael 2026-12-08 as the follow-up named in ADR 0013 ("Not done").

## Context
ADR 0013 ranks what people look up *inside* Lineage. It cannot see how they got here: the search-engine queries ("arxiv citation graph", "paper lineage visualization") that brought them to lineage-graph.vercel.app. Google Search Console is the only owned source of those queries. The ask: add them as a fourth list, `searches`, on `/#trending`, in `GET /api/highlights`, the CLI, the MCP tool and the post text, without breaking ADR 0013's rules (no request-path upstream, no free text from the public reaching `/` unfiltered).

## Decisions
| # | Decision | Why |
|---|---|---|
| S1 | **Auth: a Google Cloud service account**, added to the Search Console property as a *Restricted* user. The cron signs an RS256 JWT with `node:crypto` and exchanges it at `oauth2.googleapis.com/token` for a 1 h token, scope `webmasters.readonly`. No `googleapis` dependency | OAuth user consent needs a refresh token tied to Michael's Google account, which expires after 7 days while the consent screen is in "Testing", breaks on a password change, and grants every property he owns. A service account sees only the properties it is added to, read-only, and does not expire. Signing one JWT is ~40 lines; the SDK is ~100 MB of install |
| S2 | **Property: URL-prefix `https://lineage-graph.vercel.app/`, verified by the HTML meta tag.** `layout.tsx` emits `<meta name="google-site-verification">` from `GOOGLE_SITE_VERIFICATION` when it is set | A Domain property needs a DNS TXT record, and `vercel.app` DNS is Vercel's, not ours. The meta tag is the one method that needs nothing outside this repo and its env. If a custom domain is added later, add a Domain property for it and change `GSC_SITE_URL` |
| S3 | **Read inside the daily cron only** (`/api/cron/highlights`), in parallel with the PostHog queries. `/`, `/api/highlights`, CLI and MCP read the stored Blob payload, as in ADR 0013 H2 | Keeps "one runtime upstream (Semantic Scholar)" for visitors. The new secret is read by one route |
| S4 | **Window: the 7 days ending 3 days ago, compared with the 7 before.** Two fixed `searchAnalytics.query` calls, `dimensions: ["query"]`, `type: "web"`, `rowLimit: 250` | Search Console data lands 2–3 days late; a window ending today would always look like a drop. No caller can change the request (same rule as H4) |
| S5 | **Privacy floor, on top of Google's.** Search Console already omits anonymised rare queries (ones issued by too few users over months). We still require **≥ 3 clicks this week**, then normalise (lowercase, collapse spaces, ≤ 80 chars) and drop any query that has characters outside `[a-z0-9 .:/'+&-]`, contains `@`, or has 7+ consecutive digits (emails, phone numbers, ids). A query that fails is dropped, not trimmed | Search queries are free text typed by strangers. Google's threshold is the strong guard (one person cannot reach it); the clicks floor stops a query that is popular but irrelevant (impressions without clicks), and the character rules keep contact details off `/` even if Google lets one through |
| S6 | **Ranking is Tier 0**, the same shape as H3: score = clicks + max(0, clicks − last week's clicks); ties → impressions, then query; top 5; `isNew` when last week had 0 | Explainable, and one rule for every list |
| S7 | **Each source has its own status.** `searchesStatus`: `ok` · `empty` (worked, nothing passed the floor) · `off` (no `GOOGLE_SERVICE_ACCOUNT_JSON`) · `unavailable` (configured but failed). A Search Console failure does **not** fail the cron: papers, authors and repos are stored, `searches` is `[]` with `unavailable`, and the cron logs `highlights_searches_error` and returns `ok: true, searches: "unavailable"`. A PostHog failure still fails the whole run (ADR 0013) | Search Console is a second, independent upstream; letting it block the first would turn one outage into two. The empty list is labelled, never filled from an older payload |
| S8 | **Schema stays `version: 1`**: `searches` defaults to `[]` and `searchesStatus` to `off` when absent, so yesterday's stored payload still parses | Adding an optional list is not a breaking change for readers |
| S9 | Search rows are **not links** on `/` (there is no Lineage page for a query). In `post`, they appear as a "Searches that found Lineage" section in quotes; `postShort` stays papers-only | Linking to a search engine would be an outbound ad for it; the query itself is the information |

## Rejected
- *OAuth refresh token for Michael's account*: see S1.
- *Workload Identity Federation (Vercel OIDC → GCP, no key at all)*: the better long-term answer, but it needs a GCP pool, provider and IAM binding before anything works. Revisit if the key ever has to be rotated.
- *Domain property via DNS*: not possible on `vercel.app` (S2).
- *Third-party SEO tools / keyword APIs*: paid, and estimates rather than our own clicks (same as ADR 0013).
- *Showing impressions-only queries*: a query people see but never click is not "what brought people here".

## Setup (one time, Michael)
1. Google Cloud: create (or pick) a project, enable the **Google Search Console API**, create a service account, add a JSON key.
2. Search Console: add a URL-prefix property `https://lineage-graph.vercel.app/`, choose **HTML tag**, put the `content` value in Vercel env `GOOGLE_SITE_VERIFICATION`, redeploy, press **Verify**.
3. Search Console → Settings → Users and permissions → add the service account's email as **Restricted**.
4. Vercel env (Production): `GOOGLE_SERVICE_ACCOUNT_JSON` = the whole key file. Optional `GSC_SITE_URL` (default `https://lineage-graph.vercel.app/`).

## Not done
- Real Search Console call times are unmeasured; record the first run's `searches_ms` in the envelope.
- A newly verified property has no history for ~2–3 days, and Google only backfills from verification, so `searches` reads `empty` for the first week or so.
