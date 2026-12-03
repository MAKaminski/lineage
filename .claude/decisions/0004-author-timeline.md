# ADR 0004 — Author timeline (a person's works over time)

Date: 2026-12-03 · Status: accepted · Asked for by Michael 2026-12-03 (example: Guillermo Navas-Palencia).

## Context
Ask: type a person's name and get a new kind of graph, a timeline of the papers they wrote. arXiv-only is acceptable; other venues if easy.

Measured 2026-12-03 for the example author:
- **OpenAlex**: 1 profile (ORCID 0000-0002-2278-6070), 11 works: journal articles, an LNCS paper, 3 theses, 3 arXiv preprints, SSRN. 2 calls, 279 ms.
- **Semantic Scholar**: 2 profiles (11 + 3 papers); the smaller one includes an unrelated medical paper. Keyless calls from the sandbox were throttled.

## Decisions
| # | Decision | Why |
|---|---|---|
| A1 | **Source: OpenAlex** (keyed, ADR 0003 key), not Semantic Scholar | One merged profile with ORCID, work types and venues; covers journals, theses and preprints, not only arXiv; S2 split this author and misattributed a paper |
| A2 | Name → **candidates first** (`/author?q=`, top 5 with institution + ORCID); exactly one match jumps to `/author/[id]` | Names are ambiguous; never guess silently. URLs use the stable OpenAlex id |
| A3 | All work types, labelled with six chips (journal article, preprint, conference, thesis, book, other); journal-typed works on SSRN/arXiv count as preprints | The ask allowed arXiv-only, but the data was free; the chips keep them distinguishable |
| A4 | Every work with an arXiv id (from its DOI or any arxiv.org location) links to `/abs/[id]`, the lineage graph | Ties the two products together: person → paper → idea branches. 4 of 11 for the example |
| A5 | View = year strip (one dot per work, coloured by type, click to filter) + git-log rows grouped by year | Same shell, palette, row and chip patterns as the paper view (no new layout) |
| A6 | Year-only works (OpenAlex `YYYY-01-01`) show the year | Avoids implying a date OpenAlex does not have |
| A7 | CDN cache 1 day; **not** stored in Blob | An author's list grows; papers are immutable per version, authors are not. Revisit if OpenAlex cost or latency demands it |
| A8 | Cap 600 works (3 cursor pages), `meta.truncated` banner beyond | Bounds latency for prolific authors |
| A9 | Command bar and ⌘K accept a name (`looksLikeName`: letters, no digits/URL chars); CLI `lineage author search|timeline` | One input, one registry, one grammar |
| A10 | Rule steps only; no model | Every number is countable, as for papers |

## Not done (rungs)
Co-author network graph; per-year topic labels; merging duplicate profiles (S2 + OpenAlex, or two OpenAlex ids); talks and unindexed technical reports (not in either index); storing author snapshots.
