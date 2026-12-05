"""Corpus for the backfill: arXiv papers 2022-01..2026-11, 6 strata, 1 slice of 5 per month-stratum.
Saves each paper's Semantic Scholar references (contexts, intents, cited paper) as raw JSON. Rule-only."""
import csv, json, random, sys, time, urllib.parse, urllib.request, urllib.error
import xml.etree.ElementTree as ET
from pathlib import Path

OUT = Path(__file__).parent; RAW = OUT / "raw"; RAW.mkdir(exist_ok=True)
random.seed(20261205)
A = "{http://www.w3.org/2005/Atom}"; OS = "{http://a9.com/-/spec/opensearch/1.1/}"; X = "{http://arxiv.org/schemas/atom}"
STRATA = {"cs.LG": "cat:cs.LG", "cs.CL": "cat:cs.CL", "cs.CV": "cat:cs.CV", "cs.DL": "cat:cs.DL",
          "q-fin": "cat:q-fin.*", "stat": "cat:stat.*"}
PER = 5
UA = {"User-Agent": "lineage-intent-backfill/1.0 (mkaminski1337@gmail.com)"}


def arxiv(q, start, n):
    url = "https://export.arxiv.org/api/query?" + urllib.parse.urlencode(
        {"search_query": q, "start": start, "max_results": n, "sortBy": "submittedDate", "sortOrder": "ascending"})
    for i in range(5):
        try:
            r = ET.fromstring(urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=60).read())
            time.sleep(3.1); return r
        except Exception as e:
            print("arxiv retry", i, e, file=sys.stderr, flush=True); time.sleep(10 * (i + 1))
    return None


def months():
    for y in range(2022, 2027):
        for m in range(1, 13):
            if (y, m) > (2026, 11):
                return
            yield y, m


def sample():
    p = OUT / "corpus_sample.csv"
    rows = list(csv.DictReader(open(p))) if p.exists() else []
    done = {(r["month"], r["stratum"]) for r in rows}
    for y, m in months():
        last = 15 if (y, m) == (2026, 11) else 28
        for s, cat in STRATA.items():
            key = f"{y}-{m:02d}"
            if (key, s) in done:
                continue
            q = f"{cat} AND submittedDate:[{y}{m:02d}010000 TO {y}{m:02d}{last}2359]"
            r = arxiv(q, 0, 1)
            if r is None:
                continue
            total = int(r.find(OS + "totalResults").text)
            if total == 0:
                continue
            start = random.randrange(max(1, min(total, 9000) - PER))
            r = arxiv(q, start, PER)
            if r is None:
                continue
            for e in r.findall(A + "entry"):
                rows.append({"arxiv_id": e.find(A + "id").text.rsplit("/abs/", 1)[1].split("v")[0], "month": key,
                             "stratum": s, "primary_cat": e.find(X + "primary_category").get("term"),
                             "published": e.find(A + "published").text[:10]})
            with open(p, "w", newline="") as f:
                w = csv.DictWriter(f, fieldnames=list(rows[0])); w.writeheader(); w.writerows(rows)
            print(key, s, total, flush=True)
    return rows


def pull(rows):
    url = ("https://api.semanticscholar.org/graph/v1/paper/arXiv:{}/references"
           "?fields=contexts,intents,isInfluential,citedPaper.paperId,citedPaper.year,citedPaper.title&limit=1000")
    seen = set()
    for r in sorted(rows, key=lambda r: random.Random(r["arxiv_id"]).random()):
        aid = r["arxiv_id"]
        if aid in seen or (RAW / f"{aid}.json").exists():
            continue
        seen.add(aid)
        for i in range(8):
            try:
                body = urllib.request.urlopen(urllib.request.Request(url.format(aid), headers=UA), timeout=60).read()
                (RAW / f"{aid}.json").write_bytes(body); print("ok", aid, flush=True); break
            except urllib.error.HTTPError as e:
                if e.code == 429:
                    time.sleep(3 * (i + 1)); continue
                (RAW / f"{aid}.json").write_text(json.dumps({"error": e.code})); print("err", aid, e.code, flush=True); break
            except Exception as e:
                print("exc", aid, e, flush=True); time.sleep(3)
        time.sleep(1.0)


if __name__ == "__main__":
    rows = sample(); print("sampled", len(rows), flush=True)
    pull(rows); print("DONE", flush=True)
