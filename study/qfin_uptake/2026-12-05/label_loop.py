"""Incrementally label every context-bearing citation with the fine-tuned MiniLM (probabilities saved per citing paper)."""
import json, glob, time, sys, os
from pathlib import Path
import numpy as np, torch
from transformers import AutoTokenizer, AutoModelForSequenceClassification
torch.set_num_threads(2)
M="/home/claude/backfill/model_minilm_ft_cond"
tok=AutoTokenizer.from_pretrained(M); model=AutoModelForSequenceClassification.from_pretrained(M).eval()
def text(r): return " ||| ".join(c[:400] for c in r["contexts"][:3])
while True:
    files=[f for f in sorted(glob.glob("raw/*.json")) if not os.path.exists("pred/"+Path(f).stem+".npy")]
    for f in files:
        try: d=json.load(open(f)).get("data") or []
        except Exception: continue  # still being written
        T=[text(r) for r in d if r.get("contexts")]
        P=np.zeros((0,3),dtype=np.float32)
        if T:
            out=[]
            with torch.no_grad():
                for i in range(0,len(T),64):
                    out.append(torch.sigmoid(model(**tok(T[i:i+64],truncation=True,max_length=128,padding=True,return_tensors="pt")).logits).numpy())
            P=np.vstack(out)
        np.save("pred/"+Path(f).stem+".npy",P)
    if os.path.exists("STOP") and not files: break
    time.sleep(20)
print("LABEL DONE")
