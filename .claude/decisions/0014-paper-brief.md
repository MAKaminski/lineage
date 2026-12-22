# ADR 0014 — Paper Brief: purpose, findings, dollars

Date: 2026-12-21 · Status: accepted · Asked for by Michael 2026-12-21 ("anytime we feed a URL through, it does this sort of analysis… part of what we see rendered on the HTML page… export… MCP").

## Context
Michael reviewed two arXiv papers (NuFormer 2.0, HAT-GPT-S) with a Bottom-line format — Purpose, Discovered, Dollars — then drill-downs (metrics → flow, benefits & costs → tables). He wants every Lineage lookup to produce it, on the page, in the export, and over MCP. Until now Lineage ran no model: every number was a Tier 0 rule.

## Decisions
| # | Decision | Why |
|---|---|---|
| B1 | **One judgment step, `AI.brief.write`, on Sonnet 5.5** (thinking off) | Michael chose Sonnet over Haiku for better Dollars reasoning (2026-12-21). Haiku stays a one-line switch (`BRIEF_MODEL`) |
| B2 | **Generate on every lookup**, stored forever in Blob `briefs/v1/{id}.json` | Michael's choice. Same pattern as bundles (ADR 0002): pay once per paper, $0 for every later view; CDN 30 d |
| B3 | **Daily cap `BRIEF_DAILY_USD` = $1.00**, ledger `briefs/spend/{day}.json`, $0.10 reserved per call | Public site, anyone can paste URLs. $1/day ≈ 22 Sonnet briefs via the Gateway. Over the cap → 429 until 00:00 UTC; stored briefs keep serving |
| B4 | **Rules around the model**: extract (abstract + key sections + tables, ≤ 48K chars) before; validate (every finding/metric number must be printed in the text) after | Cuts input ~100K → ~12K tokens (≈ $0.20 → $0.044 on Gateway rates). Metric bars only show printed numbers; other misses are flagged in the UI, never silently shown |
| B5 | **Tables are copied by rules, never by the model** | Exact numbers, $0 |
| B6 | **Dollars is an illustration with labeled assumptions**, exempt from the number check | A paper never states your book size; the math is shown so a reader can swap inputs |
| B7 | **Brief needs only arXiv**, not Semantic Scholar | Papers S2 hasn't indexed yet (e.g. 2612.30145) still get a brief under the empty state (`StandaloneBrief`) |
| B8 | Export JSON = `Graph` + `brief` when present; MCP `paper_brief` = text Bottom line + Brief as structured content | One registry entry (`paper.brief`) feeds palette, shortcut `4` and MCP |
| B10 | **Call the model through Vercel AI Gateway with the deployment's OIDC token** (`anthropic/claude-sonnet-5.5`). `ANTHROPIC_API_KEY` or `AI_GATEWAY_API_KEY` override it if ever set | Michael (2026-12-21): Lineage already has its identity on Vercel; Blob uses the same OIDC token. No model key to create, store or rotate, one fewer service; Gateway's Sonnet 5.5 price ($2/$10 per M) is below direct ($3/$15). Spend shows on the team's AI Gateway credits |
| B9 | arXiv only (DOI / S2 papers → 422 `not_arxiv`). **Superseded by ADR 0016** | Full text comes from arXiv HTML; other publishers are paywalled or have no stable HTML |

## Addendum 2026-12-21: index, live strip, $0 refresh
| # | Decision | Why |
|---|---|---|
| B11 | **`/briefs` lists every stored brief**, from one Blob object `briefs/index.json` (newest first), appended when a brief is written and rebuilt from `briefs/v1/` if missing | Michael: "a page where they're all listed". One small read per CDN miss instead of N brief reads; same store, same read-modify-write pattern as the ledger |
| B12 | **Home-page live strip** (`LiveBriefs`): last 5 briefs, "N min ago · someone briefed <title>", polls `/api/briefs` every 30 s | Michael: a FOMO hook that shows people are using it. Anonymous by design: Lineage stores no identity, so no names or locations are shown |
| B11a | **The index self-heals**: each read lists `briefs/v1/` (1 call) and adds stored briefs missing from `briefs/index.json` | Found 2026-12-21: 7 briefs written back to back left 4 out of the index, since Blob reads can trail a write and the read-modify-write lost rows |
| B13 | **`EXTRACT_VERSION`**: a stored brief below it gets its rule-owned tables re-parsed from arXiv on the next lookup, **no model call**, then saved | Fixes briefs written before a rule change (2612.13142's TeX tables) for $0 instead of $0.05 per paper |

Extended by ADR 0016 (papers off arXiv) and ADR 0017 (verdicts).

## Accepted risks
- Spend ledger is read-modify-write: two briefs finishing in the same second can lose one increment (≤ $0.07 over the cap). In-process de-dupe stops two tabs on the same new paper paying twice.
- Live eval of the prompt is TBD until the first preview deploy (the OIDC token only exists on Vercel); unit tests fake the model at the HTTP contract.

## Rungs (not built)
- E1: Playwright test on a stored fixture brief; MCP App view for `paper_brief` (text-only today).
- E2: Haiku first, Sonnet on validator failure (would cut cost ~60%).
- E3: Re-brief on a new arXiv version (vN) of the paper.
- E4: DOI papers with open full text. Built for medRxiv, bioRxiv and PMC (ADR 0016); ACL Anthology is not.

## Revisit when
The ledger shows the cap hit on ≥ 3 days in a week (raise cap or move to E2), or unverified numbers appear in > 20% of briefs (tighten the prompt).
