# ADR 0007 — Repo lineage: the papers behind a GitHub repository (+ E1 topic branches)

Date: 2026-12-05 · Status: accepted · Asked for by Michael 2026-12-05 ("where's there overlap between what we've built here and [the OSS repos we commit to]… draw more attention… through Lineage"), on Product Hunt launch day.

## Context
OSS libraries that implement research (optbinning, moov-io/watchman) cite their papers in a README, `CITATION.cff` or `docs/`. Lineage already maps any arXiv paper, so a repo page is a new entry point into the same rules, not new logic. Mapping optbinning's paper (2001.08025) also exposed a weakness: its references barely cite each other (1 edge), so 89% of points fell into `misc/`.

## Decision
| # | Decision | Why |
|---|---|---|
| R1 | **Route `/repo/[owner]/[name]` + `GET /api/repo/[owner]/[name]` → `RepoPapers`**; registry `repo.map` on CLI, ⌘K and MCP (`repo_map`) | One verb on every surface; the MCP tool list test catches drift |
| R2 | **Extraction is Tier 0 regex** over README, `CITATION.cff` and ≤ 24 doc files (git tree → `pickDocFiles`), read from `raw.githubusercontent.com` | No model needed for a fixed-pattern task; raw has no API rate limit |
| R3 | **GitHub API is optional**: metadata + one recursive tree call; rate-limited → README + `CITATION.cff` only, with a visible warning | Unauthenticated limit is 60/h per IP on shared Vercel IPs; degrade, don't fail. `GITHUB_TOKEN` (public read-only) lifts it to 5,000/h |
| R4 | **Each paper goes through `serveGraph`**, ≤ 8, sequential, no new builds after 40 s (rest `skipped`) | Same seed → Blob → live path, so a repo view also warms each paper's `/abs` page; sequential respects S2's 1 req/s |
| R5 | **Partial results cache 5 min, complete ones 1 d** | A transient S2 429 must not stick for a day |
| R6 | **Badge = shields.io static badge** linking to the repo page, copy-paste only | No badge endpoint to run; maintainers opt in by pasting |
| R7 | **E1: topic branches**. When `misc/` > 35% of points, misc papers join a named branch sharing a distinctive title word, then shared words form `~word/` branches (≥ 2 titles, `kind: "topic"`) up to 6 | optbinning misc 89% → 49%; dense papers (all seeds) unchanged; `~` keeps "grouped by title" distinct from "linked by citation" |

## Not done (rungs)
- E2: DOI → arXiv resolution via OpenAlex (DOIs are listed, not mapped).
- E3: a repo view inside the MCP App (text only for now).
- E4: an SVG badge endpoint that shows live counts.
- Posting badges or links in upstream repos: maintainers' call, not ours.

## Verification
`src/lib/repo.test.ts` (10), `src/lib/branch.test.ts` (5), MCP tool list test; local `next start` 2026-12-05: optbinning → 2 papers in 6.0 s cold, watchman empty (README-only, API blocked locally), 404 state; Playwright at 1280 and 390 px.

## Revisit when
GitHub API 403s show up in logs often enough to need `GITHUB_TOKEN`, or a repo's papers regularly exceed the 40 s budget.
