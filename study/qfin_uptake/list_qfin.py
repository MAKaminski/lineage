"""Enumerate every arXiv paper listed in q-fin.* (primary or cross-list), 2022-01..2026-11-15. Rule-only."""
import csv, sys, time, urllib.parse, urllib.request, calendar
import xml.etree.ElementTree as ET
A="{http://www.w3.org/2005/Atom}";O="{http://a9.com/-/spec/opensearch/1.1/}";X="{http://arxiv.org/schemas/atom}"
UA={"User-Agent":"lineage-qfin-study/1.0 (mkaminski1337@gmail.com)"}
def q(search,start,n):
    url="https://export.arxiv.org/api/query?"+urllib.parse.urlencode({"search_query":search,"start":start,"max_results":n,"sortBy":"submittedDate","sortOrder":"ascending"})
    for i in range(6):
        try:
            r=ET.fromstring(urllib.request.urlopen(urllib.request.Request(url,headers=UA),timeout=90).read()); time.sleep(3.1)
            if r.find(O+"totalResults") is not None: return r
        except Exception as e: print("retry",i,e,file=sys.stderr,flush=True)
        time.sleep(10*(i+1))
    raise RuntimeError(search)
rows={}
for y in range(2022,2027):
    for m in range(1,13):
        if (y,m)>(2026,11): break
        last=15 if (y,m)==(2026,11) else calendar.monthrange(y,m)[1]
        s=f"cat:q-fin.* AND submittedDate:[{y}{m:02d}010000 TO {y}{m:02d}{last}2359]"
        start=0; total=None
        while total is None or start<total:
            r=q(s,start,1000); total=int(r.find(O+"totalResults").text); es=r.findall(A+"entry")
            if not es: break
            for e in es:
                aid=e.find(A+"id").text.rsplit("/abs/",1)[1].split("v")[0]
                rows[aid]={"arxiv_id":aid,"month":f"{y}-{m:02d}","published":e.find(A+"published").text[:10],"primary_cat":e.find(X+"primary_category").get("term"),"title":" ".join(e.find(A+"title").text.split())}
            start+=len(es)
        print(y,m,total,len(rows),flush=True)
        with open("qfin_papers.csv","w",newline="") as f:
            w=csv.DictWriter(f,fieldnames=["arxiv_id","month","published","primary_cat","title"]); w.writeheader(); w.writerows(rows.values())
print("DONE")
