# qfin_uptake: "Cited as a Method: Quantitative Finance, 2022–2026" (P2)

Method uptake in arXiv quantitative finance, 2022-01 to 2026-11-15. Every q-fin paper's references are labeled with the frozen MiniLM intent model (release `intent-backfill-v1`), and cited works are grouped into eight method families by title rules.

**Current results: the pull of 2026-12-27/28.** It replaces the pull of 2026-12-04/05, whose files are kept in `2026-12-05/`.

| File | What it is |
|---|---|
| `qfin_papers.csv` | Census: 7,480 arXiv q-fin papers (primary or cross-list) |
| `list_qfin.py` | Builds the census from the arXiv API |
| `pull_and_label.py` | Pulls references from Semantic Scholar (no API key) and labels each citation |
| `analyze.py` | Family rules, duplicate merging, and every table and result below |
| `results.json` | Tables 1 and 2, used ratios with 95% intervals (Figure 2), overlap, transformer checks |
| `table3_by_year.csv` | Table 3: the biggest risers (first 25 rows) and fallers (last 10), with counts by year |
| `share_by_quarter.csv` | Share of method citations by family and quarter (Figure 1) |
| `testing_tools_by_year.csv` | Exploratory: papers citing three testing tools for any reason. Chosen after seeing the 2026 jump |
| `family_map_top60.csv` | The 60 works cited most for the method, and their family |
| `2026-12-05/` | The first pull: scripts, results, and that version of the paper |

## What changed from the first pull

- Semantic Scholar lists some works more than once. Records with the same title, DOI or arXiv number are now merged (895 works). The top ten in Table 3 are the same.
- Adoption percentages (Table 1) moved by 0.3 points or less.
- Adoption is the percent of papers **with at least one method citation**, not of all papers.
- References that Semantic Scholar couldn't match to a paper (13.1%) are left out, as before.

## Reproduce

```
python3 list_qfin.py                                        # optional: the census is included
QFIN_MODEL=intent-backfill-minilm.zip python3 pull_and_label.py   # hours: Semantic Scholar throttles calls without a key
python3 analyze.py work/edges.csv.gz
```

Needs `numpy`, `pandas`, `torch` and `transformers`. Raw Semantic Scholar responses and citing sentences are not redistributed. A new pull will differ slightly, because Semantic Scholar keeps updating its records.
