"""Pull Semantic Scholar references (contexts, intents, cited-paper metadata) for every listed q-fin paper."""
import csv, json, sys, time, urllib.request, urllib.error
from pathlib import Path
W=int(sys.argv[1]); N=int(sys.argv[2]); RAW=Path("raw")
URL=("https://api.semanticscholar.org/graph/v1/paper/arXiv:{}/references?fields=contexts,intents,isInfluential,"
     "citedPaper.paperId,citedPaper.title,citedPaper.year,citedPaper.externalIds,citedPaper.citationCount&limit=1000")
UA={"User-Agent":"lineage-qfin-study/1.0 (mkaminski1337@gmail.com)"}
while True:
    ids=open("targets.txt").read().split()
    todo=[a for i,a in enumerate(ids) if int(a.replace(".",""))%N==W and not (RAW/f"{a}.json").exists()]
    listed_done=True
    if not todo:
        if listed_done: break
        time.sleep(30); continue
    for a in todo:
        for i in range(10):
            try:
                b=urllib.request.urlopen(urllib.request.Request(URL.format(a),headers=UA),timeout=60).read()
                (RAW/f"{a}.json").write_bytes(b); break
            except urllib.error.HTTPError as e:
                if e.code==429: time.sleep(1.0+0.5*i); continue
                (RAW/f"{a}.json").write_text(json.dumps({"error":e.code})); break
            except Exception as e: time.sleep(3)
        time.sleep(0.15)
print("PULL DONE",W,flush=True)
