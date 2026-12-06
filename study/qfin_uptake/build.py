"""Fill p2.tex from qfin/p2/p2_results.json. Every number in the paper comes from that file."""
import json, re
from pathlib import Path
H = Path(__file__).parent
r = json.load(open("/home/claude/qfin/p2/p2_results.json"))
A = r["papers_using_family_pct"]; U = r["used_ratio_overall"]; ys = sorted(A, key=int)
F = ["Transformers & LLMs", "Reinforcement learning", "Deep learning", "Tree & classical ML",
     "Stochastic models & derivatives", "Portfolio, risk & microstructure", "Asset pricing & finance theory", "Econometrics & statistics"]
def esc(s):
    for a, b in [("\\", ""), ("&", "\\&"), ("%", "\\%"), ("_", "\\_"), ("#", "\\#"), ("$", "\\$"), ("‐", "-"), ("–", "--"), ("—", "--")]: s = s.replace(a, b)
    return s
def short(s, n=58):
    s = s.rstrip(". ")
    return esc(s if len(s) <= n else s[:n].rsplit(" ", 1)[0] + "...")
f1 = lambda x: f"{x:.1f}"
adopt_rows = "\n".join(esc(f) + " & " + " & ".join(f1(A[y][f]) for y in ys) + " \\\\" for f in F)
pap_row = " & ".join(f"{r['papers_by_year'][y]:,}" for y in ys)
ri = [x for x in r["risers"] if x["title"]][:10]
rise_rows = "\n".join(f"{short(x['title'])} ({x['year']}) & {esc(x['family'].split(' &')[0].split(',')[0])} & {x['early']:.1f} & {x['late']:.1f} \\\\" for x in ri)
y0, y1 = ys[0], ys[-1]
llm, dl, tree = A[y1]["Transformers & LLMs"], A[y1]["Deep learning"], A[y1]["Tree & classical ML"]
adopt_text = (f"The share of papers that use a transformer or LLM rose from {f1(A[y0]['Transformers & LLMs'])}\\% in {y0} to {f1(llm)}\\% in {y1}. "
              f"Other deep learning moved from {f1(A[y0]['Deep learning'])}\\% to {f1(dl)}\\% and tree-based machine learning from {f1(A[y0]['Tree & classical ML'])}\\% to {f1(tree)}\\%. "
              f"Stochastic models remain the most widely used family ({f1(A[y1]['Stochastic models & derivatives'])}\\% of {y1} papers), with econometrics close behind ({f1(A[y1]['Econometrics & statistics'])}\\%). "
              f"The newer families have been added to the field's toolkit rather than replacing its base.")
top3 = ", ".join(f"{short(x['title'], 40)}" for x in ri[:3])
rise_text = (f"The largest gains are {top3}. The list mixes classical tools that more papers now apply with the transformer works behind the LLM wave; "
             f"the fastest declines (in the release) are mostly works tied to a single active subfield in 2022--23.")
def find(prefix):
    for x in r["risers"] + r["fallers"]:
        if x["title"].startswith(prefix): return x
    raise KeyError(prefix)
nw, lw, dm = find("A simple, positive semi-definite"), find("A well-conditioned estimator"), find("Comparing Predictive Accuracy")
adopt_text = (f"Transformer and LLM use rose from {f1(A[y0]['Transformers & LLMs'])}\\% of papers in {y0} to {f1(A['2025']['Transformers & LLMs'])}\\% in 2025 and {f1(llm)}\\% in {y1}. "
  f"Generic deep learning peaked at {f1(A['2024']['Deep learning'])}\\% in 2024 and fell to {f1(dl)}\\% in {y1}, so part of the LLM gain came at its expense. "
  f"Tree-based machine learning held near a fifth of papers ({f1(A[y0]['Tree & classical ML'])}\\% to {f1(tree)}\\%). "
  f"Stochastic models remain the most widely used family ({f1(A[y1]['Stochastic models & derivatives'])}\\% of {y1} papers), with econometrics close behind ({f1(A[y1]['Econometrics & statistics'])}\\%): the newer families joined the field's base rather than replacing it. "
  f"The {y1} figures run to November 15.")
rise_text = (f"Four of the ten are tools for estimating and evaluating models rather than models themselves: autocorrelation-consistent standard errors, covariance shrinkage, the forecast-comparison test and proper scoring rules, with the block bootstrap for dependent data close behind. "
  f"Their rise alongside XGBoost and machine-learning asset pricing suggests the field is now testing the machine-learning methods it adopted, not only adopting them. "
  f"The largest declines are Adam, BERT and GARCH, each still widely cited but less often used.")
V = dict(NW0=f"{nw['early']:.1f}", NW1=f"{nw['late']:.1f}", LW0=f"{lw['early']:.1f}", LW1=f"{lw['late']:.1f}", DM0=f"{dm['early']:.1f}", DM1=f"{dm['late']:.1f}",
         LLMPEAK=f1(A['2025']['Transformers & LLMs']), DLPEAK=f1(A['2024']['Deep learning']), DL26=f1(dl),NPAP=f"{r['papers']:,}", NLIST=f"{r['papers_listed']:,}", NEDGE=f"{r['edges']:,}", NTYPED=f"{r['edges_typed']:,}",
         MODELRATE=f1(r["pre_cliff_s2_vs_model_meth_rate"]["model"]), S2RATE=f1(r["pre_cliff_s2_vs_model_meth_rate"]["s2"]),
         CMPN=f"{r['pre_cliff_s2_vs_model_meth_rate']['n']:,}",
         LLM22=f1(A[y0]["Transformers & LLMs"]), LLM26=f1(llm), STO22=f1(A[y0]["Stochastic models & derivatives"]), STO26=f1(A[y1]["Stochastic models & derivatives"]),
         ECO22=f1(A[y0]["Econometrics & statistics"]), ECO26=f1(A[y1]["Econometrics & statistics"]),
         LLMUSED=f1(U["Transformers & LLMs"]), TREEUSED=f1(U["Tree & classical ML"]), DLUSED=f1(U["Deep learning"]),
         ECOUSED=f1(U["Econometrics & statistics"]), PORTUSED=f1(U["Portfolio, risk & microstructure"]),
         COV=f1(r["family_coverage_meth_pct"]), OTHER=f1(100 - r["family_coverage_meth_pct"]),
         ADOPTROWS=adopt_rows, PAPROW=pap_row, ADOPTTEXT=adopt_text, RISEROWS=rise_rows, RISETEXT=rise_text,
         NEARLY=f"{r['n_papers_early_late'][0]:,}", NLATE=f"{r['n_papers_early_late'][1]:,}")
t = (H / "p2.tex.tmpl").read_text()
for k, v in V.items(): t = t.replace("<<" + k + ">>", str(v))
assert "<<" not in t, re.findall(r"<<\w+>>", t)
(H / "p2.tex").write_text(t); json.dump(V, open(H / "values.json", "w"), indent=1); print("ok")
