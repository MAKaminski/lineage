"""Second, independent collection path: Semantic Scholar references endpoint, unauthenticated
shared pool, 1 call per paper. Walks the interleaved sample from the END so it meets the
lineage-API path in the middle. Overlapping papers are used to check agreement."""
import csv, json, random, sys, time, urllib.request, urllib.error
from pathlib import Path

OUT = Path(__file__).parent
rows = list(csv.DictReader(open(OUT / "sample.csv")))
rows = sorted(rows, key=lambda r: random.Random(r["arxiv_id"]).random())[::-1]
path = OUT / "coverage_direct.csv"
done = {r["arxiv_id"] for r in csv.DictReader(open(path))} if path.exists() else set()
fields = ["arxiv_id", "stratum", "quarter", "primary_cat", "published", "status", "refs", "resolved",
          "with_context", "with_intent", "influential", "methodology", "result", "background", "ms"]
f = open(path, "a", newline=""); w = csv.DictWriter(f, fieldnames=fields)
if not done:
    w.writeheader()
URL = ("https://api.semanticscholar.org/graph/v1/paper/arXiv:{}/references"
       "?fields=contexts,intents,isInfluential,paperId&limit=1000")
for r in rows:
    if r["arxiv_id"] in done:
        continue
    lineage_done = set()
    lp = OUT / "coverage.csv"
    if lp.exists():
        lineage_done = {x["arxiv_id"] for x in csv.DictReader(open(lp)) if x["status"] == "ok"}
    if False:
        print("met lineage path; stopping"); break
    row = {k: r[k] for k in ("arxiv_id", "stratum", "quarter", "primary_cat", "published")}
    t0 = time.time()
    for attempt in range(8):
        try:
            req = urllib.request.Request(URL.format(r["arxiv_id"]), headers={"User-Agent": "lineage-coverage-study/1.0"})
            d = json.loads(urllib.request.urlopen(req, timeout=60).read()).get("data") or []
            ints = [set(x.get("intents") or []) for x in d]
            row.update(status="ok", refs=len(d), resolved=sum(1 for x in d if (x.get("citedPaper") or {}).get("paperId")),
                       with_context=sum(1 for x in d if x.get("contexts")), with_intent=sum(1 for s in ints if s),
                       influential=sum(1 for x in d if x.get("isInfluential")),
                       methodology=sum(1 for s in ints if "methodology" in s), result=sum(1 for s in ints if "result" in s),
                       background=sum(1 for s in ints if "background" in s))
            break
        except urllib.error.HTTPError as e:
            if e.code == 429:
                time.sleep(3 * (attempt + 1)); continue
            row.update(status=f"http{e.code}"); break
        except Exception as e:
            row.update(status="err:" + type(e).__name__); time.sleep(3)
    else:
        row.update(status="http429")
    row["ms"] = int(1000 * (time.time() - t0))
    w.writerow(row); f.flush(); done.add(r["arxiv_id"])
    print(r["arxiv_id"], row["status"], row.get("refs"), row.get("with_intent"), row["ms"], flush=True)
    time.sleep(1.0)
print("DONE")
