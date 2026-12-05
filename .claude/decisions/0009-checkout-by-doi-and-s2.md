# ADR 0009 — Checkout by DOI or Semantic Scholar id (issue #10, OPP-2.1)

Date: 2026-12-05 · Status: accepted · Asked for by Michael 2026-12-05 ("go for OPP-2.1").

## Context
Checkout only took arXiv ids, so any reference not on arXiv (LSTM 1997, most journal papers) was a dead end: `Enter` did nothing, the paste box rejected DOIs, and the CLI exited 1.

## Decision
| # | Decision | Why |
|---|---|---|
| K1 | One **paper key** everywhere: arXiv id, `s2:<40 hex>`, or `doi:<doi>`. `FE.url.parse` returns `{kind, id, key, path}` | One shape for routes, store, CLI, MCP; arXiv keys unchanged, so the 5 seeds and existing Blob objects keep working (no migration) |
| K2 | `doi:` is **input only**: the server resolves it with one S2 call (`paper/DOI:x`) to the arXiv id or `s2:<id>` and stores/serves by that | One Blob object per paper, not one per alias; `/doi/...` replaces its URL with the canonical one |
| K3 | Routes **`/paper/[s2Id]`** and **`/doi/[...doi]`**, same screen as `/abs/[id]`; `Head.key` added, `Head.arxivId` nullable | Re-uses the paper view; no new layout |
| K4 | OpenAlex fallback looks up by **DOI** (arXiv → `10.48550/arXiv.{id}`; S2 → `externalIds.DOI`) | Lets non-arXiv papers with no S2 references still get a graph (LSTM: 18 refs from OpenAlex) |
| K5 | An arXiv DOI (`10.48550/arXiv.X`) parses straight to arXiv `X` | 0 extra calls for the commonest DOI paste |

## Accept
`src/lib/parse.test.ts`: 12 existing arXiv forms unchanged + 10 new valid + 8 invalid, 100%. Route contract test on LSTM (s2 key: 2 S2 calls; DOI: 3; unknown DOI: 404). Seeds unchanged apart from `head.key`. e2e: `Enter` on LSTM opens `/paper/<s2Id>`.

## Not done (rungs)
OPP-2.3 E1/E2 (from issue #10) stay open.
