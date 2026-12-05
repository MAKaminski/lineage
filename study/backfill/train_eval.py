"""Train/evaluate citation-intent classifiers that reproduce Semantic Scholar's pre-cliff labels.

Unit: one citation (citing arXiv paper -> cited paper) with >=1 context sentence.
Target: multi-hot over {background, methodology, result}; all-zero = S2 gave no label.
Split (temporal, grouped by citing paper): train < 2024-01-01; test 2024-01-01 .. 2024-10-31.
Thresholds tuned on the last 20% (by date) of train. Post-cliff (>= 2024-11-01) is never used for training.
Models: majority baselines, TF-IDF+LR, frozen MiniLM embeddings+LR, frozen SPECTER2-base embeddings+LR.
"""
import csv, glob, json, time, sys
from pathlib import Path
import numpy as np
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import f1_score, precision_score, recall_score

OUT = Path(__file__).parent
LABELS = ["background", "methodology", "result"]
CUT = "2024-11-01"; TEST_START = "2024-01-01"

meta = {}
for p in ["/home/claude/study/sample.csv", str(OUT / "corpus_sample.csv")]:
    for r in csv.DictReader(open(p)):
        meta.setdefault(r["arxiv_id"], r)


def load():
    rows = []
    for f in glob.glob(str(OUT / "raw/*.json")):
        aid = Path(f).stem
        m = meta.get(aid)
        if not m:
            continue
        d = json.load(open(f)).get("data") or []
        for r in d:
            ctx = r.get("contexts") or []
            if not ctx:
                continue
            it = set(r.get("intents") or [])
            cp = r.get("citedPaper") or {}
            rows.append({"citing": aid, "published": m["published"], "stratum": m["stratum"],
                         "cited": cp.get("paperId"), "cited_year": cp.get("year"),
                         "text": " ||| ".join(c[:400] for c in ctx[:3]),
                         "n_ctx": len(ctx), "y": [int(l in it) for l in LABELS],
                         "influential": bool(r.get("isInfluential"))})
    return rows


def thresholds(P, Y):
    th = []
    for j in range(Y.shape[1]):
        best = (0.5, -1)
        for t in np.arange(0.05, 0.95, 0.025):
            f = f1_score(Y[:, j], P[:, j] >= t, zero_division=0)
            if f > best[1]:
                best = (t, f)
        th.append(best[0])
    return np.array(th)


def metrics(Yp, Y):
    out = {"macro_f1": f1_score(Y, Yp, average="macro", zero_division=0),
           "micro_f1": f1_score(Y, Yp, average="micro", zero_division=0),
           "any_label_acc": float(((Yp.sum(1) > 0) == (Y.sum(1) > 0)).mean()),
           "exact_match": float((Yp == Y).all(1).mean())}
    for j, l in enumerate(LABELS):
        out[f"{l}_f1"] = f1_score(Y[:, j], Yp[:, j], zero_division=0)
        out[f"{l}_p"] = precision_score(Y[:, j], Yp[:, j], zero_division=0)
        out[f"{l}_r"] = recall_score(Y[:, j], Yp[:, j], zero_division=0)
    return {k: round(float(v), 4) for k, v in out.items()}


def fit_lr(Xtr, Ytr, C=4.0):
    ms = []
    for j in range(Ytr.shape[1]):
        m = LogisticRegression(C=C, max_iter=3000, class_weight="balanced")
        m.fit(Xtr, Ytr[:, j]); ms.append(m)
    return ms


def predict(ms, X):
    return np.column_stack([m.predict_proba(X)[:, 1] for m in ms])


def embed(name, texts, cache):
    if cache.exists():
        E = np.load(cache)
        if len(E) == len(texts):
            return E, None
    from sentence_transformers import SentenceTransformer
    model = SentenceTransformer(name, device="cpu")
    t0 = time.time()
    E = model.encode(texts, batch_size=64, show_progress_bar=False, normalize_embeddings=True)
    rate = len(texts) / (time.time() - t0)
    np.save(cache, E)
    return E, rate


if __name__ == "__main__":
    rows = load()
    pre = [r for r in rows if r["published"] < CUT]
    post = [r for r in rows if r["published"] >= CUT]
    tr = sorted([r for r in pre if r["published"] < TEST_START], key=lambda r: r["published"])
    te = [r for r in pre if r["published"] >= TEST_START]
    k = int(0.8 * len(tr)); fit, val = tr[:k], tr[k:]
    Y = lambda rs: np.array([r["y"] for r in rs])
    res = {"n": {"citations_with_context": len(rows), "pre": len(pre), "post": len(post), "train_fit": len(fit),
                 "val": len(val), "test": len(te), "papers_pre": len({r['citing'] for r in pre}),
                 "papers_post": len({r['citing'] for r in post}), "papers_test": len({r['citing'] for r in te})},
           "label_rates_train": dict(zip(LABELS, Y(tr).mean(0).round(4).tolist())),
           "label_rates_test": dict(zip(LABELS, Y(te).mean(0).round(4).tolist())),
           "no_label_rate_test": round(float((Y(te).sum(1) == 0).mean()), 4), "models": {}}
    Yte = Y(te)
    # Baselines
    res["models"]["always_background"] = metrics(np.tile([1, 0, 0], (len(te), 1)), Yte)
    res["models"]["prior_majority"] = metrics(np.tile((Y(tr).mean(0) >= 0.5).astype(int), (len(te), 1)), Yte)
    # TF-IDF + LR
    t0 = time.time()
    vec = TfidfVectorizer(ngram_range=(1, 2), min_df=2, max_features=200000, sublinear_tf=True)
    Xf = vec.fit_transform([r["text"] for r in fit]); ms = fit_lr(Xf, Y(fit))
    th = thresholds(predict(ms, vec.transform([r["text"] for r in val])), Y(val))
    Xtr_all = vec.fit_transform([r["text"] for r in tr]); ms = fit_lr(Xtr_all, Y(tr))
    t1 = time.time(); Pte = predict(ms, vec.transform([r["text"] for r in te])); dt = time.time() - t1
    res["models"]["tfidf_lr"] = {**metrics((Pte >= th).astype(int), Yte), "thresholds": th.round(3).tolist(),
                                 "infer_per_sec": round(len(te) / max(dt, 1e-6))}
    tfidf = (vec, ms, th)
    # Embedding models
    best = ("tfidf_lr", res["models"]["tfidf_lr"]["macro_f1"])
    emb_models = {"minilm_lr": "sentence-transformers/all-MiniLM-L6-v2", "specter2_lr": "allenai/specter2_base"}
    if "--no-specter" in sys.argv:
        emb_models.pop("specter2_lr")
    if len(sys.argv) > 1 and sys.argv[1] == "--fast":
        emb_models = {}
    all_texts = [r["text"] for r in rows]
    for key, name in emb_models.items():
        try:
            E, rate = embed(name, all_texts, OUT / f"emb_{key}.npy")
        except Exception as e:
            res["models"][key] = {"error": repr(e)[:200]}; continue
        idx = {id(r): i for i, r in enumerate(rows)}
        Eof = lambda rs: E[[idx[id(r)] for r in rs]]
        ms = fit_lr(Eof(fit), Y(fit), C=2.0); th = thresholds(predict(ms, Eof(val)), Y(val))
        ms = fit_lr(Eof(tr), Y(tr), C=2.0); Pte = predict(ms, Eof(te))
        res["models"][key] = {**metrics((Pte >= th).astype(int), Yte), "thresholds": th.round(3).tolist(),
                              "embed_per_sec_cpu2": round(rate) if rate else None}
        if res["models"][key]["macro_f1"] > best[1]:
            best = (key, res["models"][key]["macro_f1"])
        np.save(OUT / f"post_pred_{key}.npy", (predict(ms, Eof(post)) >= th).astype(int))
        np.save(OUT / f"post_prob_{key}.npy", predict(ms, Eof(post)))
    res["best"] = best[0]
    # Backfill with TF-IDF always (cheap, reproducible) and record which is best
    vec, ms, th = tfidf
    Ppost = predict(ms, vec.transform([r["text"] for r in post]))
    np.save(OUT / "post_prob_tfidf_lr.npy", Ppost)
    json.dump(res, open(OUT / "eval.json", "w"), indent=1)
    with open(OUT / "rows_post.jsonl", "w") as f:
        for r in post:
            f.write(json.dumps({k: r[k] for k in ("citing", "published", "stratum", "cited", "cited_year", "n_ctx")}) + "\n")
    print(json.dumps(res, indent=1))
