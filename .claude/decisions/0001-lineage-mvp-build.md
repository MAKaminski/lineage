# ADR 0001 — Lineage MVP build decisions

Date: 2026-11-28 · Status: accepted · Decided with Michael in the kickoff session.

## Context
Build spec + FINDINGS (2026-11-27) define a Vercel-only, no-database, no-LLM tool. These are the implementation calls made inside the spec, and the deviations from it.

## Decisions
| # | Decision | Why |
|---|---|---|
| P1 | **2 Semantic Scholar calls per cold build** (references; `paper/batch` with HEAD + refs → metadata and ref→ref edges), not 3 | Approved 2026-11-28. Cold p95 ≈ 2 s vs ≈ 3 s; capacity 1,200 → 1,800 builds/h. Verified live 2026-11-28 (Mistral 7B: 2 calls, 1.93 s, keyless) |
| D1 | v2 views: `/abs/[id]?tab=graph\|blame\|stakes`, keys 1/2/3 | v2 supersedes Graph/People/Timeline |
| D2 | CLI grammar `lineage paper map\|blame\|stakes\|checkout`, `seeds list` | One name per component; design's `lineage checkout` was off-grammar |
| D3 | UI-only actions are registry entries too (replay, filter, ascii, share, card, export, open, j/k, theme) | ⌘K + shortcuts from one registry |
| D4 | Untyped refs = grey chip, points 1 + 2·influential | FINDINGS §2: keyword classifier worse than baseline |
| D5 | Branch = parent-linked chain; a fork becomes its own branch only if its subtree ≥ max(3 pts, 6% of total); ≤ 6 named branches, rest `misc/` | Pure continuation-child chains left 55–72% of points in misc on the seeds; subtree forks bring misc to 11–33% |
| D5b | **Branch name = slug of its highest-points paper**, not the chain root (deviation from SPEC) | Roots are often generic early papers (`adam/`, `gradient-flow/`); top paper reads as the idea (`bart/`, `editing/`) |
| D6 | Graph plots resolved refs with a year; unresolved = "detached" in the log only | Honest partial state |
| D7 | Blame credits the first 10 authors per paper | 500-author tech reports flood blame |
| D8 | Checkout only for refs with an arXiv id; otherwise S2 link | `/abs/` is arXiv-keyed |
| D9 | JS budget 190 KB gzip | v2 libraries |
| D10 | S2 client: `x-api-key` only if `S2_API_KEY` set; `limit=1000` + `next`; batch ≤ 500 ids; no sleeps between calls; request path 2 retries (1 s / 2 s, honours Retry-After ≤ 5 s); seeds 6 retries × 3 s | KICKOFF + FINDINGS §4 + S2 swagger |
| D10b | **Reverses D10's "no sleeps" when keyed:** with `S2_API_KEY` set, calls within a build start ≥ 1,050 ms apart; keyless stays unpaced | Measured 2026-11-28 after the key landed: 9/10 keyed cold builds hit 429 on call 2 (fired < 1 s after call 1), 5 fell to lanes mode, 1 returned 503. The key's 1 req/s is strict per client |
| D11 | Cache: 200 → 30 d + 7 d swr; lanes mode → 300 s; 404 → 1 h; 503/504/502 → no-store | Errors must not pin in the CDN |
| D12 | `/api/og/[id]` reads the graph through `/api/graph` (CDN), never rebuilds | No double S2 load from crawlers |
| D13 | Sankey conserves at every node; `referenceCount` gap reported separately (RAG Δ 1) | Real data |
| D14 | CLI runs in-repo on Node ≥ 24 type stripping (`pnpm lineage`); no npm publish | Outward-facing; 77 ms startup |
| D15 | Web Analytics + Speed Insights (Vercel-native) only on Vercel; Hobby = page views, no custom events | DISTRIBUTION "Measure" |
| D16 | Depth 1 only; the depth toggle is removed (E1 later) | Michael 2026-11-28: "clean it up" |
| D17 | Raw S2 responses (`fixtures/s2/`) stay local; committed fixtures (`fixtures/min/`) hold only fields the app displays | S2 API license restricts redistributing raw responses |
| D18 | Paper pages are static (seeds prerendered; others ISR); `?tab=` read client-side | Repeat views must be CDN hits, not function invocations |

## Not done (cut or deferred)
E1 depth 2, E2 LaTeX footnotes, E3 OpenAlex, E4 descendants, E5 offline Ollama narration, minimap, merge-base, README badge.
