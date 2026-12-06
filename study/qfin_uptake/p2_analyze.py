"""P2: method uptake in quantitative finance, 2022-01..2026-11, from model-typed citations.
Every citation in every period is typed by the same model (no Semantic Scholar labels), so the series
is consistent across the 2024 intent cliff. Method families are assigned by rules on cited titles."""
import csv, json, os, re, collections
import numpy as np, pandas as pd
import matplotlib; matplotlib.use("Agg"); import matplotlib.pyplot as plt

OUT = "p2"; os.makedirs(OUT, exist_ok=True); FIG = "/home/claude/paper_p2/figs"; os.makedirs(FIG, exist_ok=True)
th = np.load("/home/claude/backfill/post_th_minilm_ft_cond.npy")
FAM = [  # precedence order: first match wins
 ("Transformers & LLMs", r"language model|\bllms?\b|\bgpt|\bbert\b|finbert|transformer|attention is all|llama|qwen|deepseek|mistral|gemini|claude|foundation model|chronos|timesfm|time-?series forecasting.*(foundation|pre-?train)|instruction|prompt|chain-of-thought|in-context|retrieval-augmented|\bagents?\b.*(llm|language)|bloomberggpt|fingpt|tradingagents|finmem|pixiu|lag-llama|moirai"),
 ("Reinforcement learning", r"reinforcement|policy optimization|q-learning|actor-critic|deterministic policy|soft actor|markov decision|alphago|bandit"),
 ("Deep learning", r"neural|deep learning|\blstm\b|long short-term|convolution|recurrent|autoencoder|adversarial|\bgan\b|diffusion model|denoising|deeplob|adam: a method|dropout|batch normalization|weight decay|deep hedging|physics-informed|imagenet|residual learning|informer|itransformer|patchtst|temporal fusion|n-beats|graph attention|graph convolution"),
 ("Tree & classical ML", r"xgboost|gradient boost|boosting|random forest|lightgbm|catboost|support vector|scikit|interpreting model predictions|shap\b|lasso|machine learning|classification and regression trees|k-nearest|isolation forest|hyperparameter|optuna|ensemble"),
 ("Stochastic models & derivatives", r"option|stochastic volatility|black-scholes|pricing of|jump|l[eé]vy|rough vol|hawkes|self-exciting|point process|monte carlo|volatility surface|\bsvi\b|local volatility|martingale|stochastic (differential|calculus|control)|brownian|heston|term structure|interest rate model|rough|fourier|characteristic function|partial differential|pde|american options|calibrat|implied vol|smile|sabr|variance swap|stochastic"),
 ("Portfolio, risk & microstructure", r"portfolio|optimal execution|value-at-?\s?risk|risk measure|expected shortfall|market impact|price impact|order book|liquidity|insider trading|optimal transport|mean-variance|risk parity|market making|high[- ]frequency|limit order|algorithmic trading|trading strateg|execution|hedging|arbitrage"),
 ("Asset pricing & finance theory", r"asset pricing|fama|factor model|risk factors|cross-section of|expected returns|stock returns|momentum|anomal|equilibrium|capital|market efficiency|efficient market|capm|risk premium|corporate|bank|credit|default|monetary|inflation|economic|crises|bubble"),
 ("Econometrics & statistics", r"garch|autoregress|heteroskedastic|heteroscedastic|cointegrat|bootstrap|predictive accuracy|realized vol|multiple test|covariance|estimator|regression|autocorrelation|unit root|time series|false discovery|panel data|stylized facts|sharpe ratio|backtest|forecast|scoring rule|estimation|inference|statistic|likelihood|bayesian|copula|quantile|extreme value|tail|correlation|volatility|variance|confidence set|model confidence|hypothesis"),
]
FAMS = [f for f, _ in FAM] + ["Other"]
RX = [(f, re.compile(p, re.I)) for f, p in FAM]
def family(title):
    t = title or ""
    for f, rx in RX:
        if rx.search(t): return f
    return "Other"

meta = {r["arxiv_id"]: r for r in csv.DictReader(open("qfin_papers.csv"))}
rows = []; cited = {}
for aid, m in meta.items():
    f, p = f"raw/{aid}.json", f"pred/{aid}.npy"
    if not (os.path.exists(f) and os.path.exists(p)): continue
    j = json.load(open(f))
    if "error" in j: continue
    d = j.get("data") or []; P = np.load(p); k = 0; seen = set()
    for r in d:
        cp = r.get("citedPaper") or {}; pid = cp.get("paperId")
        meth = None
        if r.get("contexts"):
            pr = P[k]; k += 1; lab = (pr >= th).astype(int)
            if lab.sum() == 0: lab[pr.argmax()] = 1
            meth = int(lab[1])
        if not pid or pid in seen: continue
        seen.add(pid); cited.setdefault(pid, cp)
        rows.append((aid, m["published"], pid, meth, int(bool(r.get("intents"))), int("methodology" in (r.get("intents") or []))))
    assert k == len(P), aid
df = pd.DataFrame(rows, columns=["citing", "published", "cited", "meth", "s2_any", "s2_meth"])
df["published"] = pd.to_datetime(df.published)
df["q"] = df.published.dt.to_period("Q").astype(str); df["year"] = df.published.dt.year
df["family"] = df.cited.map(lambda c: family(cited[c].get("title")))
typed = df[df.meth.notna()].copy()
res = {"papers": int(df.citing.nunique()), "papers_listed": len(meta), "edges": len(df), "edges_typed": len(typed),
       "meth_edges": int(typed.meth.sum()), "distinct_cited": int(df.cited.nunique())}
# coverage of the family map, by methodology citations
mt = typed[typed.meth == 1]
res["family_coverage_meth_pct"] = round(100 * float((mt.family != "Other").mean()), 1)
# 1) share of methodology citations by family, per year and per quarter
share_y = (mt.groupby(["year", "family"]).size() / mt.groupby("year").size()).unstack(fill_value=0)[FAMS]
share_q = (mt.groupby(["q", "family"]).size() / mt.groupby("q").size()).unstack(fill_value=0)[FAMS]
res["share_by_year"] = (100 * share_y).round(1).to_dict("index")
res["meth_cites_by_year"] = mt.groupby("year").size().to_dict()
res["papers_by_year"] = df.groupby("year").citing.nunique().to_dict()
# 2) used-to-cited ratio by family and year (methodology / typed)
ratio = (typed.groupby(["year", "family"]).meth.mean()).unstack()[FAMS]
res["used_ratio_by_year"] = (100 * ratio).round(1).to_dict("index")
res["used_ratio_overall"] = (100 * typed.groupby("family").meth.mean()).round(1).to_dict()
# 3) per-paper adoption: share of papers that use at least one method of a family
pp = mt.groupby(["year", "citing"]).family.agg(set).reset_index()
adopt = {y: {f: round(100 * float(np.mean([f in s for s in g.family])), 1) for f in FAMS} for y, g in pp.groupby("year")}
res["papers_using_family_pct"] = adopt
# 4) consistency check across the cliff: model vs S2 methodology rate, where S2 labels exist (pre-cliff)
pre = typed[(typed.published < "2024-11-01") & (typed.s2_any == 1)]
res["pre_cliff_s2_vs_model_meth_rate"] = {"n": len(pre), "s2": round(100 * pre.s2_meth.mean(), 1), "model": round(100 * pre.meth.mean(), 1)}
# 5) works by method citations, early (2022-23) vs late (2025-26), normalized per 1,000 citing papers
def per_k(sub):
    n = sub.citing.nunique(); g = sub[sub.meth == 1].groupby("cited").citing.nunique()
    return g / n * 1000, n
e, ne = per_k(typed[typed.year.isin([2022, 2023])]); l, nl = per_k(typed[typed.year.isin([2025, 2026])])
both = pd.concat([e.rename("early"), l.rename("late")], axis=1).fillna(0)
both["delta"] = both.late - both.early
def lab(pid): c = cited[pid]; return {"title": (c.get("title") or "")[:100], "year": c.get("year"), "family": family(c.get("title"))}
res["n_papers_early_late"] = [ne, nl]
res["risers"] = [{**lab(p), "early": round(r.early, 1), "late": round(r.late, 1)} for p, r in both.sort_values("delta", ascending=False).head(15).iterrows()]
res["fallers"] = [{**lab(p), "early": round(r.early, 1), "late": round(r.late, 1)} for p, r in both.sort_values("delta").head(10).iterrows()]
# 6) hand-check sample of the family map: top 60 cited works by methodology citations
top = mt.groupby("cited").citing.nunique().sort_values(ascending=False).head(60)
with open(f"{OUT}/family_map_top60.csv", "w", newline="") as fh:
    w = csv.writer(fh); w.writerow(["title", "year", "family", "meth_citing_papers"])
    for pid, n in top.items(): w.writerow([cited[pid].get("title"), cited[pid].get("year"), family(cited[pid].get("title")), n])
json.dump(res, open(f"{OUT}/p2_results.json", "w"), indent=1, default=lambda o: int(o) if isinstance(o, np.integer) else float(o))
share_q.to_csv(f"{OUT}/share_by_quarter.csv")
# Figures
colors = ["#7b3fbf", "#d0442c", "#e08a1e", "#2f8f4e", "#1f6fb2", "#18a3a3", "#8c6d1f", "#6b6b6b", "#dddddd"]
fig, ax = plt.subplots(figsize=(7, 3.6))
(100 * share_q).plot.area(ax=ax, color=colors, linewidth=0)
ax.set_ylabel("% of methodology citations"); ax.set_xlabel("citing-paper quarter"); ax.set_ylim(0, 100)
ax.legend(fontsize=6.5, loc="upper left", bbox_to_anchor=(1, 1)); ax.tick_params(axis="x", labelsize=7, rotation=60)
fig.tight_layout(); fig.savefig(f"{FIG}/family_share_quarter.pdf"); fig.savefig(f"{FIG}/family_share_quarter.png", dpi=150)
fig, ax = plt.subplots(figsize=(6.4, 3.2))
ro = typed.groupby("family").meth.mean().reindex(FAMS) * 100
ax.barh(range(len(ro)), ro.values, color=colors); ax.set_yticks(range(len(ro))); ax.set_yticklabels(ro.index, fontsize=8)
ax.invert_yaxis(); ax.set_xlabel("% of typed citations that are methodology (used, not just cited)"); ax.grid(axis="x", alpha=.3)
fig.tight_layout(); fig.savefig(f"{FIG}/used_ratio_family.pdf"); fig.savefig(f"{FIG}/used_ratio_family.png", dpi=150)
print(json.dumps({k: res[k] for k in ["papers", "papers_listed", "edges", "edges_typed", "meth_edges", "family_coverage_meth_pct", "pre_cliff_s2_vs_model_meth_rate", "used_ratio_overall"]}, indent=0, default=str))
print(pd.DataFrame(res["share_by_year"]).T.to_string())
print(pd.DataFrame(res["papers_using_family_pct"]).T.to_string())
