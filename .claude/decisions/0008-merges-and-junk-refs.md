# ADR 0008 — Merges + merge-base (issue #9) and the junk-reference rule (issue #10, OPP-2.2)

Date: 2026-12-05 · Status: accepted · Asked for by Michael 2026-12-05 ("handle the new 2 issues/feats"), from two Product Hunt launch-day questions.

## Context
- **#9:** each reference keeps one parent, so 919 of 1,128 in-set ref→ref citations across the 5 seeds (81.5%) were thrown away, and the UI could not say when two idea branches share an ancestor.
- **#10:** Semantic Scholar's parser emits non-citations (NeurIPS checklist lines, figure text, single tokens) as detached references. On 2202.05262 they put 15 points into `misc/`: 32.6% instead of 20.0%.

## Decision
| # | Decision | Why |
|---|---|---|
| M1 | **`MW.merge.assign`**: every in-set edge that is not the parent link and whose target is not newer than its source is a `Merge`. Parents untouched | Stakes, HHI and blame scores don't move; 0 new upstream calls (`refEdges` already holds the full lists) |
| M2 | **`MW.merge.base`**: per named-branch pair, the most recent node both branches reach over parent + merge links (branch nodes included, as in `git merge-base`); ties → more points; none → `null` | Matches the issue's written rule and its convergence counts (52/65 pairs). The issue's example golden (LSTM 1997 for neural-machine × deep-residual) does not follow from that rule; the rule gives Xception (2016, 5 shared), which is the golden now |
| M3 | **UI**: dashed merge edges behind toggle `m` (default off above 60 merges, which is every seed today); hovering a branch marks its merge-bases ◆; blame chips `N branches` · `merge-base: X` / `independent at depth 1` | 141–224 merges per seed would bury the branch lines if always on |
| M4 | **`paper merges`** on CLI, ⌘K and MCP (`paper_merges`); `--json` = `Graph.convergence` | One registry entry, every surface |
| J1 | **`MW.ref.classify`** (Tier 0): unresolved + 0 authors + (lowercase/digit/`c)` start, one token, `Did you` / `Figure N`, or sentence words) → `kind: "notCitation"`, 0 points, year null, folded as "N lines skipped" | The issue's literal rule would have dropped 4 of the 6 real works (null years, `Title: subtitle` patterns); this one passes the 26-row golden 20/20 junk, 0/6 real |
| J2 | `stats.refs` counts citations only; Sankey gains a `listed → not a citation` sink | Flows still conserve; the reference count no longer includes checklist lines |

## Not done (rungs)
- #9 E1 bibliographic coupling over the references' full lists (converges outside this paper), E2 depth-2 merge-base, E3 embeddings (stop rule: only if > 10% of pairs stay independent after E1 + E2).
- #10 OPP-2.1 checkout by Semantic Scholar id / DOI (next PR: touches routing, the store key and `Head.arxivId`), OPP-2.3 title-match recovery, ISBN.

## Verification
`src/lib/classify.test.ts` (5), `src/lib/merge.test.ts` (12), e2e merges + junk tests; local `next start` 2026-12-05: `m` toggles 141 merges in one frame (9.3 ms), 0 console errors; `lineage paper merges 1706.03762` prints 9 of 10 converging pairs.

## Revisit when
The junk rule misses > 10% on new papers (add patterns, not a model), or a paper shows ≤ 60 merges and the default-on view looks noisy.
