# ADR 0016 — Briefs for papers that are not on arXiv

Date: 2026-12-22 · Status: accepted · Asked for by Michael 2026-12-22 ("you need to find a different way to complete the brief. It is important."). Supersedes ADR 0014 B9.

## Context
A medRxiv link opened a graph but the Brief tab said "they need an arXiv paper". medRxiv, bioRxiv and PubMed Central all publish their papers as JATS XML through documented APIs, so one parser covers all three.

## Decisions
| # | Decision | Why |
|---|---|---|
| C1 | **Text ladder** (`MW.brief.sources`): medRxiv/bioRxiv JATS → PMC JATS → an abstract (bioRxiv API, PMC, Semantic Scholar, Europe PMC) | Best text first, $0, no PDF parsing and no new dependency or key |
| C2 | **Published APIs and the XML they link to; no page scraping** | bioRxiv's web pages rate-limit automated clients |
| C3 | **Key = the graph's key** (`s2:<hex>`; `doi:<doi>` until S2 indexes the paper) | One brief per paper however it was opened; a stored brief needs 0 lookups |
| C4 | **A refused full text gives an abstract brief marked `retryText`**, re-read after 24 h; the model runs again only if the full text came back | A temporary block must not leave a thin brief for good |
| C5 | **Europe PMC's abstract is used only if the title matches Semantic Scholar's** | It files 10.1145/2939672.2939785 (XGBoost) under a cognitive-impairment paper |
| C6 | **The fixture is synthetic** | medRxiv papers are often all-rights-reserved and this repo is public |

## Accepted limits
- Tables published as images (common on medRxiv) cannot be copied; their captions are read, and the numbers in the prose are used.
- Paywalled papers get a brief from the abstract, or none if no abstract is open.
- More papers now qualify for a brief, so the $1/day cap (ADR 0014 B3) can be reached sooner.
