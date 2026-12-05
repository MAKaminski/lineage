# Qwen LoRA on your Mac: the third model in the paper

The paper compares three citation-intent classifiers, all trained on Semantic Scholar's own pre-cliff labels: TF-IDF, a fine-tuned MiniLM, and **a small Qwen fine-tuned locally on Apple Silicon**. This folder is the Qwen rung. It needs no GPUs or cloud. The data uses the same temporal split as the paper: train/valid before 2024-01-01, test 2024-01-01 to 2024-10-31.

| File | Rows | Use |
|---|---|---|
| `train.jsonl` | 15,417 | LoRA training (`prompt` / `completion` format) |
| `valid.jsonl` | 1,714 | Validation loss |
| `test.jsonl` | 3,246 | Held-out scoring: the same test set as Table 3 in the paper |

## Run (about 30–60 min on an M-series Mac; measure it and put the number in the paper)
```sh
python3 -m venv .venv && source .venv/bin/activate
pip install mlx-lm
# Use the newest small Qwen instruct model on the Hub; 0.5B–1.5B keeps it fast.
MODEL=Qwen/Qwen2.5-0.5B-Instruct
mlx_lm.lora --model $MODEL --train --data . --iters 1500 --batch-size 8 \
  --num-layers 16 --learning-rate 1e-4 --adapter-path adapters --max-seq-length 384
python3 score_qwen.py --model $MODEL --adapters adapters   # writes qwen_eval.json
```
Then send me `qwen_eval.json` and the wall-clock time. It goes into Table 3 as "Qwen LoRA (local, Apple Silicon)", with the cost per 1M citations at $0 marginal.
