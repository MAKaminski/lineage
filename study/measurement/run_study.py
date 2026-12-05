"""Coverage study: how much of a new arXiv paper's citation graph is labeled?

Stage 1 (rule): stratified sample from the arXiv API (16 quarters x 5 strata x 6 papers).
Stage 2 (rule): fetch each paper's graph from the deployed lineage API.
Stage 3 (rule): per-paper coverage row -> coverage.csv
No model anywhere in this pipeline.
"""
import csv, json, random, sys, time, urllib.parse, urllib.request
import xml.etree.ElementTree as ET
from pathlib import Path

OUT = Path(__file__).parent
random.seed(20261204)
ATOM = "{http://www.w3.org/2005/Atom}"
OS = "{http://a9.com/-/spec/opensearch/1.1/}"
ARX = "{http://arxiv.org/schemas/atom}"
STRATA = {"cs.LG": "cat:cs.LG", "cs.CL": "cat:cs.CL", "cs.CV": "cat:cs.CV",
          "cs.DL": "cat:cs.DL", "q-fin": "cat:q-fin.*"}
QUARTERS = [(y, q) for y in (2023, 2024, 2025, 2026) for q in (1, 2, 3, 4)]
PER_CELL = 6
LINEAGE = "https://lineage-graph.vercel.app/api/graph/{}"


def get(url, timeout=60):
    req = urllib.request.Request(url, headers={"User-Agent": "lineage-coverage-study/1.0 (mkaminski1337@gmail.com)"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read()


def arxiv(q, start, n):
    url = "https://export.arxiv.org/api/query?" + urllib.parse.urlencode(
        {"search_query": q, "start": start, "max_results": n, "sortBy": "submittedDate", "sortOrder": "ascending"})
    for attempt in range(4):
        try:
            root = ET.fromstring(get(url))
            time.sleep(3.1)
            return root
        except Exception as e:  # rate limit / transient
            print("arxiv retry", attempt, e, file=sys.stderr); time.sleep(10 * (attempt + 1))
    raise RuntimeError("arXiv API failed: " + q)


def sample():
    path = OUT / "sample.csv"
    rows = list(csv.DictReader(open(path))) if path.exists() else []
    done_cells = {(r["quarter"], r["stratum"]) for r in rows}
    for (y, q) in QUARTERS:
        m0 = 3 * (q - 1) + 1
        lo = f"{y}{m0:02d}010000"; hi = f"{y}{m0 + 2:02d}282359"
        if (y, q) == (2026, 4):
            hi = "202611152359"  # leave >2 weeks for indexing at 2026-12-04
        for s, cat in STRATA.items():
            if (f"{y}Q{q}", s) in done_cells:
                continue
            qq = f"{cat} AND submittedDate:[{lo} TO {hi}]"
            total = int(arxiv(qq, 0, 1).find(OS + "totalResults").text)
            got = set()
            # one contiguous slice of PER_CELL papers at a random offset (1 API call)
            start = random.randrange(max(1, min(total, 9000) - PER_CELL))
            for e in arxiv(qq, start, PER_CELL).findall(ATOM + "entry"):
                aid = e.find(ATOM + "id").text.rsplit("/abs/", 1)[1].split("v")[0]
                if aid in got:
                    continue
                got.add(aid)
                rows.append({"arxiv_id": aid, "stratum": s, "quarter": f"{y}Q{q}",
                             "primary_cat": e.find(ARX + "primary_category").get("term"),
                             "published": e.find(ATOM + "published").text[:10],
                             "title": " ".join(e.find(ATOM + "title").text.split())})
            print(f"{y}Q{q} {s}: total={total} took={len(got)}", flush=True)
            # write incrementally
            with open(path, "w", newline="") as f:
                w = csv.DictWriter(f, fieldnames=list(rows[0].keys())); w.writeheader(); w.writerows(rows)
    return rows


def coverage(rows):
    path = OUT / "coverage.csv"
    raw = OUT / "raw"; raw.mkdir(exist_ok=True)
    done = {r["arxiv_id"] for r in csv.DictReader(open(path))} if path.exists() else set()
    fields = ["arxiv_id", "stratum", "quarter", "primary_cat", "published", "status", "refs", "resolved",
              "with_context", "with_intent", "influential", "methodology", "result", "background",
              "branches", "top2_share", "hhi", "s2_calls", "ms"]
    f = open(path, "a", newline=""); w = csv.DictWriter(f, fieldnames=fields)
    if not done:
        w.writeheader()
    for i, r in enumerate(rows):
        if r["arxiv_id"] in done:
            continue
        t0 = time.time(); row = {k: r[k] for k in ("arxiv_id", "stratum", "quarter", "primary_cat", "published")}
        try:
            body = get(LINEAGE.format(r["arxiv_id"]), timeout=90)
            (raw / f"{r['arxiv_id']}.json").write_bytes(body)
            d = json.loads(body); nodes = d.get("nodes", []); st = d.get("stats", {})
            intents = [set(n.get("intents") or []) for n in nodes]
            row.update(status="ok", refs=st.get("refs", len(nodes)), resolved=st.get("resolved"),
                       with_context=sum(1 for n in nodes if n.get("contexts")),
                       with_intent=sum(1 for s in intents if s),
                       influential=sum(1 for n in nodes if n.get("influential")),
                       methodology=sum(1 for s in intents if "methodology" in s),
                       result=sum(1 for s in intents if "result" in s),
                       background=sum(1 for s in intents if "background" in s),
                       branches=st.get("branches"), top2_share=st.get("top2Share"), hhi=st.get("hhi"),
                       s2_calls=d.get("meta", {}).get("s2Calls"))
        except urllib.error.HTTPError as e:
            row.update(status=f"http{e.code}")
            if e.code == 503:
                time.sleep(10)
        except Exception as e:
            row.update(status="err:" + type(e).__name__)
        row["ms"] = int(1000 * (time.time() - t0))
        w.writerow(row); f.flush()
        print(i, row["arxiv_id"], row["status"], row.get("refs"), row.get("with_intent"), row["ms"], flush=True)
        time.sleep(1.5)


if __name__ == "__main__":
    rows = sample()
    print("sampled", len(rows), flush=True)
    rows = sorted(rows, key=lambda r: random.Random(r["arxiv_id"]).random())  # interleave strata/quarters so any prefix is balanced
    coverage(rows)
    print("DONE", flush=True)
