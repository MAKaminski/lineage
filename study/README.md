# lineage / study: The Intent Cliff and an Open Backfill (2026-12-05)

| Folder | What it reproduces |
|---|---|
| `measurement/` | §3–4: the 480-paper stratified sample, per-paper coverage counts, the cliff analysis (`python3 analyze.py`) |
| `backfill/` | §5: corpus sample, training and evaluation (`train_eval.py`, `cond_eval.py`, `finetune.py`), metrics (`eval.json`, `cond_eval.json`), scale estimate and MeMo demo (`backfill.json`) |
| `backfill/backfill_labels.csv` | Released labels: 7,452 post-cliff citations (citing arXiv ID, cited S2 paperId, p_background, p_methodology, p_result, intents) |
| `qfin/` | §6: census of q-fin papers since the cliff, in-domain validation, and `qfin_method_uptake.csv` (7,223 works ranked by method citations, with lineage links) |
| `backfill/qwen_mac/` | The local Qwen LoRA rung (Apple Silicon). The data files are rebuilt from `raw/` by `train_eval.load()` |

The fine-tuned MiniLM weights (84 MB) are attached to the GitHub release `intent-backfill-v1` (https://github.com/MAKaminski/lineage/releases/tag/intent-backfill-v1), so they aren't in git. Raw Semantic Scholar responses aren't redistributed: re-pull them with `pull_corpus.py`. Citation-context text is not included anywhere in this release.
No language model is used in sampling, collection or counting. Models appear only in §5, where they are the subject of evaluation.
