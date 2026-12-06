# ADR 0010 — Recover detached works by exact title (issue #10, OPP-2.3.E1)

Date: 2026-12-05 · Status: accepted · Asked for by Michael 2026-12-05 ("go for OPP-2.3").

## Context
After the junk rule (ADR 0008), 6 of the 26 detached rows in the 5 seeds are real works Semantic Scholar did not resolve: HF Transformers (2020), Memorizing Transformers, GPT-J-6B, Transformer Circuits, "A decomposable attention model", and a garbled repeat of Multi-task Seq2Seq.

## Decision
| # | Decision | Why |
|---|---|---|
| R1 | **`MW.ref.recover`** (Tier 0): duplicate check first (0 calls), then one OpenAlex `title.search` per row; accept **only** an exact normalised title with \|Δyear\| ≤ 1, or the single exact match when the row has no year | Exact-or-nothing keeps "every number is a rule": 0 of 20 junk rows match even when searched directly. Fuzzy or prefix matching would recover the truncated "decomposable attention" title, but it would also match "DeepMind" → "DeepMind Lab" |
| R2 | A recovered row takes OpenAlex's id, authors, year and DOI and **keeps its S2 contexts, intents and influence**; marked `resolution: "title-match"` and shown as "matched by title" | The citing sentence is HEAD's own; only the identity came from OpenAlex |
| R3 | A garbled repeat (normalised title ends with a resolved title ≥ 20 chars) becomes `kind: "duplicate"`, 0 points, folded with the skipped lines; Sankey `listed → duplicate` | Same work counted twice is a scoring error, not a detachment |
| R4 | Runs on the **first scrape only** (stored in the bundle), ≤ 10 rows, parallel, 8 s timeout, never fails the request | 0 extra calls on every later view |
| R5 | Search the title as written; retry joined only for a single-hyphen lowercase token ("trans-formers") | Joining every hyphen broke "State-of-the-Art" (recorded run, 2026-12-05) |
| R6 | Seeds apply the rule offline from recorded OpenAlex responses (`fixtures/oa-recover/`) | Seed pages match what a live scrape stores; builds stay offline and deterministic |

## Accept (measured)
3 of 6 real works resolved (2 title-match: 2106 HF Transformers, 2605 Memorizing Transformers; 1 duplicate: 1706 #40), bar ≥ 3. 0 of 20 junk matched. Misses: GPT-J-6B and Transformer Circuits (not in OpenAlex), "A decomposable attention model" (S2 truncated the title; exact rule declines). 1706.03762 goes from 41 to 40 references.

## Not done (rungs)
OPP-2.3.E2, books by ISBN (Open Library). The issue marks it "TBD: measure on a humanities seed". None of the 5 seeds has a detached book, so its value can't be measured on them. Stop rule: build E2 only if a humanities paper shows > 10% of detached rows are books.
