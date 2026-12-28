"""Pull every listed paper's references from Semantic Scholar and label each citation with the released MiniLM.
Usage: QFIN_MODEL=intent-backfill-minilm.zip python3 pull_and_label.py   (weights: GitHub release intent-backfill-v1)
Needs no API key; resumes where it stopped. Writes work/raw/ (citing sentences, never redistributed) and work/edges.csv.gz.
Run of 2026-12-27/28: 7,480 papers, 6.7 hours (Semantic Scholar throttles unauthenticated calls)."""
import csv,gzip,json,os,random,sys,threading,time,urllib.request,urllib.error,zipfile
import numpy as np
HERE=os.path.dirname(os.path.abspath(__file__)); K=os.environ.get("QFIN_WORK","work"); RAW=K+"/raw"; os.makedirs(RAW,exist_ok=True)
N=int(sys.argv[1]) if len(sys.argv)>1 else 0; OUT=K+"/edges.csv.gz"   # N>0 runs a small evenly spaced test sample
meta=list(csv.DictReader(open(HERE+"/qfin_papers.csv")))
if N: meta=meta[::len(meta)//N][:N]
U=("https://api.semanticscholar.org/graph/v1/paper/arXiv:{}/references?fields=contexts,intents,isInfluential,citedPaper.paperId,"
   "citedPaper.corpusId,citedPaper.title,citedPaper.year,citedPaper.externalIds,citedPaper.citationCount&limit=1000")
H={"User-Agent":"lineage-qfin-study/1.0 (mkaminski1337@gmail.com)"}
fn=lambda a:f"{RAW}/{a}.json.gz"
st={"ok":0,"err":0,"429":0}; t0=time.time()
def put(a,b):
    with gzip.open(fn(a)+".tmp","wb") as f: f.write(b)
    os.replace(fn(a)+".tmp",fn(a))
def work(ids):
    for a in ids:
        if os.path.exists(fn(a)): continue
        for i in range(12):
            try:
                b=urllib.request.urlopen(urllib.request.Request(U.format(a),headers=H),timeout=60).read(); json.loads(b); put(a,b); st["ok"]+=1; break
            except urllib.error.HTTPError as e:
                if e.code==429: st["429"]+=1; time.sleep(min(60,2*1.6**i)+random.random()); continue
                if e.code>=500: time.sleep(3*(i+1)); continue
                put(a,json.dumps({"error":e.code}).encode()); st["err"]+=1; break
            except Exception: time.sleep(3*(i+1))
        time.sleep(0.4)
        n=st["ok"]+st["err"]
        if n%250==0: print("pulled",n,st,round((time.time()-t0)/60,1),"min",flush=True)
ids=[m["arxiv_id"] for m in meta]
for rnd in range(3):
    th=[threading.Thread(target=work,args=(ids[w::2],)) for w in range(2)]
    [t.start() for t in th]; [t.join() for t in th]
    left=[a for a in ids if not os.path.exists(fn(a))]
    print("round",rnd,"left",len(left),flush=True)
    if not left: break
    time.sleep(60)
print("PULL DONE",st,round((time.time()-t0)/60,1),"min",flush=True)
import torch
from transformers import AutoTokenizer,AutoModelForSequenceClassification
M=K+"/model/model_minilm_ft_cond"
if not os.path.exists(M): zipfile.ZipFile(os.environ.get("QFIN_MODEL","intent-backfill-minilm.zip")).extractall(K+"/model")
th=np.load(M+"/thresholds.npy",allow_pickle=False); print("thresholds",th)
tok=AutoTokenizer.from_pretrained(M); model=AutoModelForSequenceClassification.from_pretrained(M).eval()
rows=[];T=[];bad=0;trunc=0
for m in meta:
    a=m["arxiv_id"]
    if not os.path.exists(fn(a)): bad+=1; continue
    j=json.load(gzip.open(fn(a)))
    if "error" in j: bad+=1; continue
    trunc+=j.get("next") is not None
    for r in j.get("data") or []:
        c=r.get("citedPaper") or {}; x=c.get("externalIds") or {}; k=-1
        if r.get("contexts"): k=len(T); T.append(" ||| ".join(s[:400] for s in r["contexts"][:3]))
        rows.append([a,m["published"],c.get("paperId"),c.get("corpusId"),c.get("title"),c.get("year"),x.get("DOI"),x.get("ArXiv"),int(bool(r.get("intents"))),int("methodology" in (r.get("intents") or [])),k])
print("papers missing/error",bad,"over 1000 refs",trunc,"rows",len(rows),"with text",len(T),flush=True)
P=np.zeros((len(T),3),np.float32); o=sorted(range(len(T)),key=lambda i:len(T[i])); t1=time.time()
with torch.no_grad():
    for i in range(0,len(o),64):
        b=o[i:i+64]; P[b]=torch.sigmoid(model(**tok([T[q] for q in b],truncation=True,max_length=128,padding=True,return_tensors="pt")).logits).numpy()
        if i and i%32000==0: print("labeled",i,round((time.time()-t1)/60,1),"min",flush=True)
with gzip.open(OUT,"wt",newline="") as f:
    w=csv.writer(f); w.writerow("citing,published,cited,corpus,title,year,doi,arxiv,s2_any,s2_meth,p_bg,p_meth,p_res,meth".split(","))
    for r in rows:
        k=r.pop()
        if k<0: w.writerow(r+["","","",""]); continue
        p=P[k]; lab=(p>=th).astype(int)
        if lab.sum()==0: lab[p.argmax()]=1
        w.writerow(r+[round(float(v),5) for v in p]+[int(lab[1])])
print("ALL DONE",OUT,round((time.time()-t0)/60,1),"min",flush=True)
