"""Score a LoRA-tuned Qwen on test.jsonl with the paper's metrics (micro/macro F1 per intent).
Runs on Apple Silicon via mlx-lm. Usage: python3 score_qwen.py --model <hf id> --adapters adapters"""
import argparse, json, time
from mlx_lm import load, generate

LABELS = ["background", "methodology", "result"]
ap = argparse.ArgumentParser(); ap.add_argument("--model"); ap.add_argument("--adapters", default="adapters")
ap.add_argument("--limit", type=int, default=0); a = ap.parse_args()
model, tok = load(a.model, adapter_path=a.adapters)
rows = [json.loads(l) for l in open("test.jsonl")]
if a.limit:
    rows = rows[:a.limit]
tp = [0] * 3; fp = [0] * 3; fn = [0] * 3; exact = 0; t0 = time.time()
for r in rows:
    out = generate(model, tok, prompt=r["prompt"], max_tokens=8).lower()
    pred = [int(l in out) for l in LABELS]
    gold = [int(l in r["completion"]) for l in LABELS]
    exact += pred == gold
    for j in range(3):
        tp[j] += pred[j] and gold[j]; fp[j] += pred[j] and not gold[j]; fn[j] += gold[j] and not pred[j]
f1 = [2 * tp[j] / max(1, 2 * tp[j] + fp[j] + fn[j]) for j in range(3)]
micro = 2 * sum(tp) / max(1, 2 * sum(tp) + sum(fp) + sum(fn))
res = {"model": a.model, "n": len(rows), "macro_f1": round(sum(f1) / 3, 4), "micro_f1": round(micro, 4),
       **{f"{l}_f1": round(f, 4) for l, f in zip(LABELS, f1)}, "exact_match": round(exact / len(rows), 4),
       "citations_per_sec": round(len(rows) / (time.time() - t0), 2)}
json.dump(res, open("qwen_eval.json", "w"), indent=1); print(res)
