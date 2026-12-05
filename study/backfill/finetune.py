"""Fine-tune a small transformer (multi-label, 3 intents) on the same temporal split as train_eval.py.
CPU-only. Usage: python3 finetune.py <hf_model> <tag> [max_train]"""
import json, sys, time
from pathlib import Path
import numpy as np, torch
from torch.utils.data import DataLoader
from transformers import AutoTokenizer, AutoModelForSequenceClassification
import train_eval as te

torch.set_num_threads(2); torch.manual_seed(0)
name, tag = sys.argv[1], sys.argv[2]
max_train = int(sys.argv[3]) if len(sys.argv) > 3 and sys.argv[3].isdigit() else 10**9
OUT = Path(__file__).parent
rows = te.load()
COND = "--cond" in sys.argv
if COND:
    rows = [r for r in rows if sum(r["y"]) > 0 or r["published"] >= te.CUT]
pre = [r for r in rows if r["published"] < te.CUT]; post = [r for r in rows if r["published"] >= te.CUT]
tr = sorted([r for r in pre if r["published"] < te.TEST_START], key=lambda r: r["published"])
test = [r for r in pre if r["published"] >= te.TEST_START]
k = int(0.8 * len(tr)); fit, val = tr[:k], tr[k:]
rng = np.random.default_rng(0)
if len(fit) > max_train:
    fit = [fit[i] for i in sorted(rng.choice(len(fit), max_train, replace=False))]

tok = AutoTokenizer.from_pretrained(name)
model = AutoModelForSequenceClassification.from_pretrained(name, num_labels=3, problem_type="multi_label_classification")


def batches(rs, bs, shuffle=False):
    idx = np.arange(len(rs))
    if shuffle:
        rng.shuffle(idx)
    for i in range(0, len(idx), bs):
        b = [rs[j] for j in idx[i:i + bs]]
        enc = tok([r["text"] for r in b], truncation=True, max_length=128, padding=True, return_tensors="pt")
        yield enc, torch.tensor([r["y"] for r in b], dtype=torch.float)


def probs(rs):
    model.eval(); out = []
    t0 = time.time()
    with torch.no_grad():
        for enc, _ in batches(rs, 64):
            out.append(torch.sigmoid(model(**enc).logits).numpy())
    return np.vstack(out), len(rs) / (time.time() - t0)


opt = torch.optim.AdamW(model.parameters(), lr=5e-5, weight_decay=0.01)
pos = np.array([r["y"] for r in fit]).mean(0)
lossf = torch.nn.BCEWithLogitsLoss(pos_weight=torch.tensor(np.clip((1 - pos) / np.maximum(pos, 1e-3), 1, 10), dtype=torch.float))
EPOCHS = 2; t0 = time.time()
for ep in range(EPOCHS):
    model.train()
    for step, (enc, y) in enumerate(batches(fit, 32, shuffle=True)):
        loss = lossf(model(**enc).logits, y); loss.backward(); opt.step(); opt.zero_grad()
        if step % 50 == 0:
            print(f"ep{ep} step{step} loss {loss.item():.3f} {time.time()-t0:.0f}s", flush=True)
train_s = time.time() - t0
Pv, _ = probs(val); th = te.thresholds(Pv, np.array([r["y"] for r in val]))
Pt, rate = probs(test)
res = {**te.metrics((Pt >= th).astype(int), np.array([r["y"] for r in test])), "thresholds": th.round(3).tolist(),
       "train_examples": len(fit), "train_seconds": round(train_s), "infer_per_sec_cpu2": round(rate)}
Pp, _ = probs(post)
np.save(OUT / f"post_prob_{tag}.npy", Pp); np.save(OUT / f"post_th_{tag}.npy", th)
np.save(OUT / f"test_prob_{tag}.npy", Pt)
evp = OUT / ("cond_eval.json" if COND else "eval.json")
ev = json.load(open(evp)); ev[tag] = res
json.dump(ev, open(evp, "w"), indent=1)
model.save_pretrained(OUT / f"model_{tag}"); tok.save_pretrained(OUT / f"model_{tag}")
print(json.dumps(res, indent=1))
