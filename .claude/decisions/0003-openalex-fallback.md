# ADR 0003 — OpenAlex fallback when Semantic Scholar has no references (E3)

Date: 2026-12-02 · Status: accepted · Asked for by Michael 2026-12-02 ("Build e3 so we can extract").

## Context
arXiv 2609.00006 (published 2026-07-15, 20 citations) returns `referenceCount: 0` from Semantic Scholar: S2 indexed the paper but never parsed its bibliography (`isOpenAccess: false`). OpenAlex lists 60 references for it. The paper was older than four months and already cited, so waiting for S2 was not a fix. ADR 0001 listed OpenAlex as deferred rung E3.

## Decisions
| # | Decision | Why |
|---|---|---|
| O1 | **Trigger: S2 returns 0 references only.** S2 stays the primary source and is called first | S2 has citing sentences, intents and influence; OpenAlex has none. Use the richer source whenever it has anything |
| O2 | OpenAlex calls: `GET /works/doi:10.48550/arXiv.{id}` then `GET /works?filter=openalex_id:…` in pages of 50 → 1 + ⌈refs/50⌉ calls (3 for 60 refs, 721 ms live) | arXiv DOIs cover new- and old-style ids; 50 is OpenAlex's OR-filter cap |
| O3 | Map OpenAlex works into the existing `RawBundle` reference shape (`toReferences`); ref→ref edges from each work's `referenced_works` | One pipeline: branch/rank/sankey rules, storage and the UI are unchanged |
| O4 | Every OpenAlex reference is untyped, not influential, no citing sentence → 1 point (D4) | OpenAlex records none of the three; inventing them would break "every number is a rule you can check" |
| O5 | HEAD (title, authors, date) stays from S2; `referenceCount` comes from OpenAlex so the gap warning compares like with like | S2 has the paper record; its count is the 0 we are replacing |
| O6 | Provenance: `RawBundle.refSource` and `Graph.meta.refSource = "openalex"` (absent = S2). Stamped only on OpenAlex graphs, so existing seeds and stored bundles are byte-identical | UI banner and links key off it; no migration |
| O7 | OpenAlex reference ids (`W…`) link to openalex.org; arXiv ids still drive checkout | 57/58 refs on 2609.00006 carry an arXiv id |
| O8 | OpenAlex failure or empty → the empty S2 graph is served as before (cached 1 h, not stored), logged `oa_error` | The fallback must never fail a request that would otherwise succeed |
| O9 | OpenAlex "Last, First" names are flipped to "First Last" (one comma, suffixes left) | Seen live: "Cong, Xin" |
| O10 | **Optional `OPENALEX_API_KEY`, sent as `api_key`; required in production.** No `mailto` | Preview 2026-12-02: OpenAlex answered 429 "Insufficient budget. Keyless requests from this client … share one free daily budget": Vercel's shared egress spends that budget. Local runs work keyless. The key never enters logs (traces carry labels and status only). No personal details sent to outside services (user rule), so the key is requested by the user at openalex.org, not by email from code |

## Not done
OpenAlex as a second source when S2 has *some* references (merge/dedupe across providers); citing sentences from the arXiv LaTeX source (E2).
