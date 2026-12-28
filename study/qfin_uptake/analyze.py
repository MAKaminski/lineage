"""Method uptake in arXiv quantitative finance, 2022-01 to 2026-11-15, from labeled citations. Rule-only: no model runs here.
Usage: python3 analyze.py work/edges.csv.gz   -> results.json, table3_by_year.csv, share_by_quarter.csv, testing_tools_by_year.csv, family_map_top60.csv
A cited work is counted once per citing paper. Semantic Scholar records with the same title, DOI or arXiv number are merged.
References that Semantic Scholar could not match to a paper (no paperId) are left out."""
import json, re, sys
import numpy as np, pandas as pd
YS = [2022, 2023, 2024, 2025, 2026]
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
def family(t):
    for f, rx in RX:
        if rx.search(t): return f
    return "Other"
norm = lambda t: re.sub(r"[^a-z0-9]+", "", t.lower())

d = pd.read_csv(sys.argv[1], dtype={"citing": str, "arxiv": str, "doi": str, "title": str}, low_memory=False)
d["title"] = d.title.fillna(""); d["yr"] = pd.to_datetime(d.published).dt.year
d["nt"] = d.title.map({t: norm(t) for t in d.title.unique()})
unlinked = 100 * d.cited.isna().mean()
# merge duplicate records (union-find over paperId, normalized title, DOI, arXiv number)
par = {}
def find(x):
    while par.setdefault(x, x) != x: par[x] = par[par[x]]; x = par[x]
    return x
def union(a, b):
    a, b = find(a), find(b)
    if a != b: par[b] = a
first = []
for i, (c, nt, doi, ax) in enumerate(zip(d.cited, d.nt, d.doi, d.arxiv)):
    ks = []
    if isinstance(c, str): ks.append("c" + c)
    if len(nt) >= 10: ks.append("t" + nt)
    if isinstance(doi, str): ks.append("d" + doi.lower())
    if isinstance(ax, str): ks.append("a" + ax)
    if not ks: ks = [f"r{i}"]
    for k in ks[1:]: union(ks[0], k)
    first.append(ks[0])
d["work"] = [find(k) for k in first]
allrefs = d
d = d[d.cited.notna()]
merged = int((d.groupby("work").cited.nunique() > 1).sum())
e = d.groupby(["citing", "work"], sort=False).agg(published=("published", "first"), yr=("yr", "first"), title=("title", "first"), year=("year", "first"), meth=("meth", "max")).reset_index()
fm = {t: family(t) for t in e.title.unique()}; e["family"] = e.title.map(fm)
ty = e[e.meth.notna()]; mt = ty[ty.meth == 1]
S = mt.groupby(["yr", "citing"]).family.agg(set)
adopt = {y: {f: round(100 * float(np.mean([f in s for s in g])), 1) for f in FAMS} for y, g in S.groupby(level=0)}
def boot(x, seed=1, n=1000):
    rng = np.random.default_rng(seed); g = x.groupby("citing").meth.agg(["sum", "count"]).values
    b = [100 * np.divide(*g[rng.integers(0, len(g), len(g))].sum(0)) for _ in range(n)]
    return [round(float(v), 1) for v in np.percentile(b, [2.5, 97.5])]
rate = lambda x: round(100 * float(x.meth.mean()), 1)
a, b = "Stochastic models & derivatives", "Econometrics & statistics"
A = np.array([a in s for s in S]); B = np.array([b in s for s in S])
T = "Transformers & LLMs"; t = ty[ty.family == T]; c = t.groupby(["work", "yr"]).size().unstack(fill_value=0); keep = c.index[(c[YS] >= 2).all(axis=1)]
res = {
 "papers_listed": 7480, "papers": int(e.citing.nunique()), "labeled_citations": len(ty), "method_citations": len(mt),
 "works_with_merged_records": merged, "unlinked_reference_pct": round(unlinked, 1), "family_coverage_pct": round(100 * float((mt.family != "Other").mean()), 1),
 "papers_by_year": e.groupby("yr").citing.nunique().to_dict(), "method_citations_by_year": mt.groupby("yr").size().to_dict(),
 "method_citations_per_paper": (mt.groupby("yr").size() / e.groupby("yr").citing.nunique()).round(2).to_dict(),
 "table1_adoption_pct": adopt, "table2_counts": {y: g.family.value_counts().reindex(FAMS, fill_value=0).to_dict() for y, g in mt.groupby("yr")},
 "used_ratio_pct": {f: {"pct": rate(ty[ty.family == f]), "ci95": boot(ty[ty.family == f])} for f in FAMS},
 "used_ratio_by_year_pct": {y: {f: rate(g[g.family == f]) for f in FAMS} | {"All": rate(g)} for y, g in ty.groupby("yr")},
 "transformers_used_ratio_ci95": {y: boot(g) for y, g in t.groupby("yr")},
 "transformers_same_works_every_year": {"works": len(keep), "pct": {y: rate(g) for y, g in t[t.work.isin(keep)].groupby("yr")}},
 "overlap_stochastic_econometrics": {"both_pct": round(100 * float((A & B).mean()), 1), "expected_if_independent_pct": round(100 * float(A.mean() * B.mean()), 1), "of_stochastic_pct": round(100 * float((A & B).sum() / A.sum()), 1), "of_econometrics_pct": round(100 * float((A & B).sum() / B.sum()), 1)},
}
# Table 3: method-citing papers per 1,000, 2022-23 vs 2025-26
n = ty.groupby("yr").citing.nunique(); pv = mt.groupby(["work", "yr"]).citing.nunique().unstack(fill_value=0)
n0, n1 = int(n[2022] + n[2023]), int(n[2025] + n[2026]); res["table3_papers"] = {"2022-23": n0, "2025-26": n1}
w = pd.DataFrame({"title": mt.groupby("work").title.agg(lambda s: s.mode()[0]), "per1000_2022_23": 1000 * (pv[2022] + pv[2023]) / n0, "per1000_2025_26": 1000 * (pv[2025] + pv[2026]) / n1})
w["change"] = w.per1000_2025_26 - w.per1000_2022_23; w["family"] = w.title.map(fm); w = w.join(pv.add_prefix("papers_")).sort_values("change", ascending=False)
pd.concat([w.head(25), w.tail(10)]).round(1).to_csv("table3_by_year.csv", index=False)
top = mt.groupby("work").citing.nunique().sort_values(ascending=False).head(60)
pd.DataFrame({"title": w.title.reindex(top.index), "family": w.family.reindex(top.index), "meth_citing_papers": top}).to_csv("family_map_top60.csv", index=False)
q = mt.assign(q=pd.to_datetime(mt.published).dt.to_period("Q").astype(str)).groupby(["q", "family"]).size().unstack(fill_value=0)[FAMS]
q.div(q.sum(axis=1), axis=0).round(5).to_csv("share_by_quarter.csv")
# Exploratory, chosen after seeing the 2026 jump: papers citing common testing tools for any reason
tools = {"Newey-West (1987)": "asimplepositivesemidefinitehet", "Diebold-Mariano (1995)": "comparingpredictiveaccuracy$", "Deflated Sharpe Ratio (2014)": "deflatedsharperatio"}
pd.DataFrame({k: d[d.nt.str.contains(p)].groupby("yr").citing.nunique().reindex(YS, fill_value=0) for k, p in tools.items()}).T.to_csv("testing_tools_by_year.csv", index_label="work")
json.dump(res, open("results.json", "w"), indent=1, default=lambda o: o.item()); print(json.dumps(res, default=lambda o: o.item()))
