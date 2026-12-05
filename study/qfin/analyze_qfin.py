"""q-fin application: census coverage, in-domain validation of the backfill model, and method-uptake ranking."""
import csv, json, os, collections
import numpy as np
from sklearn.metrics import f1_score
L=["background","methodology","result"]; CUT="2024-11-01"; START="2024-01-01"
th=np.load("/home/claude/backfill/post_th_minilm_ft_cond.npy")
meta={r["arxiv_id"]:r for r in csv.DictReader(open("qfin_papers.csv")) if r["published"]>=START and r["arxiv_id"] in set(open("targets.txt").read().split())}
cov=collections.defaultdict(lambda: collections.Counter()); Yg=[];Yp=[]
cited={}; stats=collections.defaultdict(lambda: collections.Counter()); done=0; refs_total=0; ctx_total=0
for aid,m in meta.items():
    f=f"raw/{aid}.json"; p=f"pred/{aid}.npy"
    if not (os.path.exists(f) and os.path.exists(p)): continue
    j=json.load(open(f))
    if "error" in j: cov["err"]["n"]+=1; continue
    d=j.get("data") or []; P=np.load(p); done+=1
    era="post" if m["published"]>=CUT else "pre"
    c=cov[era]; c["papers"]+=1
    if not d: c["zero_ref"]+=1; continue
    c["papers_with_refs"]+=1; c["refs"]+=len(d); c["ctx"]+=sum(1 for r in d if r.get("contexts")); c["intent"]+=sum(1 for r in d if r.get("intents"))
    c["papers_any_intent"]+=any(r.get("intents") for r in d)
    k=0; seen=set()
    for r in d:
        cp=r.get("citedPaper") or {}; pid=cp.get("paperId")
        lab=None
        if r.get("contexts"):
            pr=P[k]; k+=1; lab=(pr>=th).astype(int)
            if lab.sum()==0: lab[pr.argmax()]=1
            if era=="pre" and r.get("intents"):
                Yg.append([int(l in r["intents"]) for l in L]); Yp.append(lab.tolist())
        if not pid or pid in seen: continue
        seen.add(pid); cited.setdefault(pid,cp)
        s=stats[(era,pid)]; s["cites"]+=1
        if lab is not None:
            s["ctx"]+=1; s["meth"]+=int(lab[1]); s["bg_only"]+=int(lab[0] and not lab[1])
        s["infl"]+=bool(r.get("isInfluential"))
    assert k==len(P),(aid,k,len(P))
Yg=np.array(Yg);Yp=np.array(Yp)
res={"papers_listed":len(meta),"papers_done":done,"coverage":{e:dict(c) for e,c in cov.items()}}
for e in ("pre","post"):
    c=cov[e]
    if c["refs"]: res["coverage"][e].update(any_intent_pct=round(100*c["papers_any_intent"]/max(1,c["papers_with_refs"]),1),intent_pct=round(100*c["intent"]/c["refs"],2),ctx_pct=round(100*c["ctx"]/c["refs"],1))
if len(Yg): res["validation_qfin_2024"]={"n":len(Yg),"micro_f1":round(f1_score(Yg,Yp,average="micro"),3),**{f"{l}_f1":round(f1_score(Yg[:,i],Yp[:,i],zero_division=0),3) for i,l in enumerate(L)}}
def table(era,key,n=25,minc=0):
    rows=[(pid,s) for (e,pid),s in stats.items() if e==era and s["cites"]>=minc]
    by_c=sorted(rows,key=lambda x:(-x[1]["cites"],x[0])); rank_c={pid:i+1 for i,(pid,_) in enumerate(by_c)}
    top=sorted(rows,key=lambda x:(-x[1][key],-x[1]["cites"],x[0]))[:n]
    return [{"rank":i+1,"title":(cited[pid].get("title") or "")[:110],"year":cited[pid].get("year"),"arxiv":(cited[pid].get("externalIds") or {}).get("ArXiv"),
             "meth":s["meth"],"cites":s["cites"],"ctx":s["ctx"],"meth_share":round(s["meth"]/max(1,s["ctx"]),2),"rank_by_cites":rank_c[pid]} for i,(pid,s) in enumerate(top)]
res["top_method_post"]=table("post","meth",40); res["top_cites_post"]=table("post","cites",25); res["top_method_pre"]=table("pre","meth",25)
post=[s for (e,pid),s in stats.items() if e=="post"]
res["post_totals"]={"distinct_cited":len(post),"edges":sum(s["cites"] for s in post),"edges_ctx":sum(s["ctx"] for s in post),"edges_meth":sum(s["meth"] for s in post)}
# recent methods: cited papers published >=2023, by methodology citations post-cliff
rows=[(pid,s) for (e,pid),s in stats.items() if e=="post" and (cited[pid].get("year") or 0)>=2023]
res["top_recent_methods_post"]=[{"title":(cited[pid].get("title") or "")[:110],"year":cited[pid].get("year"),"arxiv":(cited[pid].get("externalIds") or {}).get("ArXiv"),"meth":s["meth"],"cites":s["cites"],"ctx":s["ctx"]} for pid,s in sorted(rows,key=lambda x:(-x[1]["meth"],-x[1]["cites"]))[:25]]
json.dump(res,open("qfin_results.json","w"),indent=1)
print(json.dumps({k:res[k] for k in ("papers_listed","papers_done","coverage","validation_qfin_2024","post_totals") if k in res},indent=0))
for r in res["top_method_post"][:25]: print(r["rank"],r["meth"],r["cites"],r["rank_by_cites"],r["year"],r["title"][:75])
print("-- recent"); [print(r["meth"],r["cites"],r["year"],r["title"][:80]) for r in res["top_recent_methods_post"][:15]]
