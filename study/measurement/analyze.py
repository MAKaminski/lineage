"""Rule-only analysis of coverage.csv -> tables (JSON/TeX) and figures (PDF)."""
import json
from datetime import date
from pathlib import Path
import pandas as pd
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt

OUT = Path(__file__).parent
FIG = OUT.parent / "paper" / "figs"; FIG.mkdir(parents=True, exist_ok=True)
AS_OF = pd.Timestamp("2026-12-04")

df = pd.read_csv(OUT / "coverage_direct.csv")
lin = pd.read_csv(OUT / "coverage.csv")
df["published"] = pd.to_datetime(df["published"])
df["age_m"] = ((AS_OF - df["published"]).dt.days / 30.44)
ok = df[(df.status == "ok") & (df.refs.fillna(0) > 0)].copy()
for c in ("with_context", "with_intent", "influential", "resolved"):
    ok[c + "_sh"] = ok[c] / ok["refs"]
ok["any_intent"] = ok["with_intent"] > 0
ok["year"] = ok.published.dt.year
bins = [0, 3, 6, 12, 24, 36, 48]
labels = ["<3", "3-6", "6-12", "12-24", "24-36", "36-48"]
ok["age_bin"] = pd.cut(ok.age_m, bins=bins, labels=labels, right=False)


def summarize(g):
    return pd.Series({
        "papers": len(g),
        "refs_median": g.refs.median(),
        "resolved_pct": 100 * g.resolved.sum() / g.refs.sum(),
        "context_pct": 100 * g.with_context.sum() / g.refs.sum(),
        "intent_pct": 100 * g.with_intent.sum() / g.refs.sum(),
        "papers_any_intent_pct": 100 * g.any_intent.mean(),
        "papers_zero_intent_pct": 100 * (1 - g.any_intent.mean()),
        "influential_pct": 100 * g.influential.sum() / g.refs.sum(),
    })


res = {
    "as_of": str(AS_OF.date()),
    "attempted": int(len(df)),
    "status_counts": df.status.value_counts().to_dict(),
    "analyzed": int(len(ok)),
    "refs_total": int(ok.refs.sum()),
    "overall": summarize(ok).round(1).to_dict(),
    "by_age": ok.groupby("age_bin", observed=True).apply(summarize).round(1).reset_index().to_dict("records"),
    "by_stratum": ok.groupby("stratum").apply(summarize).round(1).reset_index().to_dict("records"),
    "by_year": ok.groupby("year").apply(summarize).round(1).reset_index().to_dict("records"),
    "direct_latency_ms_p50": float(df[df.status == "ok"].ms.median()),
    "zero_ref_papers": int(((df.status == "ok") & (df.refs.fillna(0) == 0)).sum()),
}
lo = lin[(lin.status == "ok") & (lin.refs.fillna(0) > 0)]
res["lineage"] = {"papers": int(len(lo)), "branches_median": float(lo.branches.median()),
    "top2_share_median": round(float(lo.top2_share.median()), 3), "hhi_median": round(float(lo.hhi.median()), 3),
    "latency_ms_p50": float(lo.ms.median()), "latency_ms_p95": float(lo.ms.quantile(0.95)),
    "status_counts": lin.status.value_counts().to_dict()}
mm = lo.merge(ok, on="arxiv_id", suffixes=("_lin", "_s2"))
res["agreement"] = {"overlap_papers": int(len(mm)),
    "any_intent_agree_pct": round(100 * float(((mm.with_intent_lin > 0) == (mm.with_intent_s2 > 0)).mean()), 1) if len(mm) else None,
    "intent_count_exact_pct": round(100 * float((mm.with_intent_lin == mm.with_intent_s2).mean()), 1) if len(mm) else None,
    "context_count_exact_pct": round(100 * float((mm.with_context_lin == mm.with_context_s2).mean()), 1) if len(mm) else None,
    "refs_exact_pct": round(100 * float((mm.refs_lin == mm.refs_s2).mean()), 1) if len(mm) else None}
ok["quarter_pub"] = ok.published.dt.to_period("Q").astype(str)
res["by_quarter"] = ok.groupby("quarter_pub").apply(summarize).round(1).reset_index().to_dict("records")
ok["intent_given_context_sh"] = ok.with_intent / ok.with_context.where(ok.with_context > 0)
CUT = pd.Timestamp("2024-11-01")
pre = ok[ok.published < CUT]; post = ok[ok.published >= CUT]
exc = post[post.any_intent]
res["changepoint"] = {
    "cut": str(CUT.date()),
    "pre_papers": int(len(pre)), "pre_any_intent_pct": round(100 * float(pre.any_intent.mean()), 1),
    "pre_refs": int(pre.refs.sum()), "pre_intent_pct": round(100 * float(pre.with_intent.sum() / pre.refs.sum()), 1),
    "pre_context_pct": round(100 * float(pre.with_context.sum() / pre.refs.sum()), 1),
    "post_papers": int(len(post)), "post_any_intent_pct": round(100 * float(post.any_intent.mean()), 1),
    "post_refs": int(post.refs.sum()), "post_intent_pct": round(100 * float(post.with_intent.sum() / post.refs.sum()), 2),
    "post_context_pct": round(100 * float(post.with_context.sum() / post.refs.sum()), 1),
    "exceptions": exc[["arxiv_id", "published", "refs", "with_intent"]].astype(str).to_dict("records"),
    "last_labeled_before_cut": str(pre[pre.any_intent].published.max().date()),
    "oct2024_labeled": f"{int(ok[(ok.published>='2024-10-01')&(ok.published<CUT)].any_intent.sum())}/{int(((ok.published>='2024-10-01')&(ok.published<CUT)).sum())}",
    "nov2024_mar2025_labeled": f"{int(ok[(ok.published>=CUT)&(ok.published<'2025-04-01')].any_intent.sum())}/{int(((ok.published>=CUT)&(ok.published<'2025-04-01')).sum())}",
}
# monthly any-intent share around the cliff
m = ok.assign(month=ok.published.dt.to_period("M").astype(str)).groupby("month").agg(
    papers=("arxiv_id", "size"), any_intent=("any_intent", "sum"), refs=("refs", "sum"),
    ctx=("with_context", "sum"), intent=("with_intent", "sum")).reset_index()
m.to_csv(OUT / "by_month.csv", index=False)
json.dump(res, open(OUT / "results.json", "w"), indent=1, default=float)

# Figure 1: coverage by paper age
a = pd.DataFrame(res["by_quarter"]).rename(columns={"quarter_pub": "age_bin"})
fig, ax = plt.subplots(figsize=(6.4, 3.6))
x = range(len(a))
ax.plot(x, a.context_pct, marker="o", label="citation context present")
ax.plot(x, a.intent_pct, marker="s", label="intent label present")
ax.plot(x, a.papers_any_intent_pct, marker="^", ls="--", label="papers with any intent label")
ax.set_xticks(list(x)); ax.set_xticklabels(a.age_bin, rotation=60, fontsize=7); ax.set_xlabel("publication quarter (snapshot 2026-12-04)")
ax.set_ylabel("% (references or papers)"); ax.set_ylim(0, 100); ax.grid(alpha=.3); ax.legend(fontsize=8, loc="lower right")
for i, n in zip(x, a.papers):
    ax.annotate(f"n={int(n)}", (i, 3), ha="center", fontsize=7, color="gray")
fig.tight_layout(); fig.savefig(FIG / "coverage_by_quarter.pdf"); fig.savefig(FIG / "coverage_by_quarter.png", dpi=160)

# Figure 2: by stratum
s = pd.DataFrame(res["by_stratum"])
fig, ax = plt.subplots(figsize=(6.2, 3.0))
w = 0.38; xs = range(len(s))
ax.bar([i - w / 2 for i in xs], s.context_pct, w, label="context present")
ax.bar([i + w / 2 for i in xs], s.intent_pct, w, label="intent label present")
ax.set_xticks(list(xs)); ax.set_xticklabels(s.stratum); ax.set_ylabel("% of references"); ax.set_ylim(0, 100)
ax.grid(axis="y", alpha=.3); ax.legend(fontsize=8)
fig.tight_layout(); fig.savefig(FIG / "coverage_by_stratum.pdf"); fig.savefig(FIG / "coverage_by_stratum.png", dpi=160)
print(json.dumps(res, indent=1, default=float))
