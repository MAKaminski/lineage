# ADR 0017 — Verdicts in every brief; full author names

Date: 2026-12-22 · Status: accepted · Asked for by Michael 2026-12-22: "this is better than this… very logical rather than text-based descriptions. Not just for this paper, but for all papers", and a co-author's first name missing from the header.

## Decisions
| # | Decision | Why |
|---|---|---|
| V1 | **`verdicts[]` in the brief**: subject, relation, object, measure, both values, condition. Shown as "Determined", after Discovered | A fixed set of six relations (better than, equal to, worse than, linked to higher, linked to lower, not linked to) forces a logical statement instead of prose |
| V2 | **Same model call** as the rest of the brief | One extra field costs ~500 output tokens (≈ $0.005); a second call would re-read the whole paper |
| V3 | **Rules check each row**: numbers must be printed in the paper, and "better than" must agree with them. Failing rows are dropped and listed as unverified | A wrong comparison is worse than a missing one |
| V3a | Effects read "linked to", never "causes" | Many papers report correlations; the brief must not turn them into causes |
| V4 | **Old briefs are served at once and rewritten after the response**, once, inside the daily cap, keeping their original date | Each rewrite logs `brief_rewrite` with its result and cost, and first reads past the Blob CDN copy so a stale read never pays twice. No reader waits, and old papers don't reappear as "just briefed" |
| N1 | **Full names from OpenAlex** (`MW.author.names`), 1 call per paper, stored with the bundle. A name changes only when the surname agrees | Semantic Scholar gives "R. Gajbhiye"; OpenAlex keeps the name as printed. No name is guessed |

## Accepted limits
- If a rewrite fails, the next uncached view tries again; the $1/day cap bounds the spend.
- Authors of referenced papers keep Semantic Scholar's initials.
