# qfin_uptake: "Used, Not Cited" (P2)

Method uptake in arXiv quantitative finance, 2022-01 to 2026-11-15. Every q-fin paper's references are typed with the frozen MiniLM intent model (release `intent-backfill-v1`), and cited works are grouped into method families by the title rules in `p2_analyze.py`.

| File | What it is |
|---|---|
| `qfin_papers.csv` | Census: 7,480 arXiv q-fin papers (primary or cross-list) |
| `list_qfin.py`, `pull_refs.py`, `label_loop.py` | Listing, Semantic Scholar reference pull, labeling |
| `p2_analyze.py` | Family rules, adoption, used ratios, risers and fallers, figures |
| `p2_results.json`, `share_by_quarter.csv` | Results that every number in the paper comes from |
| `family_map_top60.csv` | Hand-check table: the 60 most-used works and their assigned family |
| `p2.tex`, `build.py` | The paper source and the script that fills it from the results |

Raw Semantic Scholar responses and citing sentences are not redistributed. Re-pull them with `pull_refs.py`.
