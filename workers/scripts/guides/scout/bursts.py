"""Topic-guide scouting: phrases that burst across many papers in a short window.

Runs on Longleaf over the full article table (all OCR'd pages). Writes bursts_cap.tsv (capitalized
phrases in article text), bursts_head.tsv (headline n-grams) and active_papers.tsv (papers per year).
Rank with rank_bursts.py, which scores by share of papers active that year so early years,
with fewer papers, are not penalized. Submit with run_bursts.sl.
Counts distinct (paper, issue-date) documents per phrase per year, for capitalized phrases in
article text and lowercase n-grams in headlines."""
import re, sys, collections, multiprocessing as mp
import pyarrow.parquet as pq

SRC = "/work/users/n/c/ncaren/newspaper-ocr/embeddings/articles_current.parquet"
STOP = set("""the a an and of in on at to for by with from as is was are were be been his her their its this that
these those it he she they we you i our your my mr mrs miss dr rev prof hon col gen capt st co inc jr sr
january february march april may june july august september october november december
monday tuesday wednesday thursday friday saturday sunday""".split())
CAP = re.compile(r"\b([A-Z][a-z]{2,}(?:\s+(?:of|the|de|and)?\s*[A-Z][a-z]{2,}){1,3})\b")
WORD = re.compile(r"[a-z]{3,}")

def work(args):
    rows = args
    cap = collections.defaultdict(set)   # (phrase, year) -> {(paper,date)}
    head = collections.defaultdict(set)
    for paper, year, date, headline, text in rows:
        if not year or year < 1895 or year > 1931: continue
        key = (paper, date)
        seen = set()
        for m in CAP.finditer(text or ""):
            p = re.sub(r"\s+", " ", m.group(1))
            first = p.split(" ", 1)[0].lower()
            if first in STOP or p in seen: continue
            seen.add(p); cap[(p, year)].add(key)
        hw = [w for w in WORD.findall((headline or "").lower()) if w not in STOP]
        hs = set()
        for n in (2, 3):
            for i in range(len(hw) - n + 1):
                hs.add(" ".join(hw[i:i+n]))
        for g in hs: head[(g, year)].add(key)
    return ({k: list(v) for k, v in cap.items()}, {k: list(v) for k, v in head.items()})

def main():
    pf = pq.ParquetFile(SRC)
    capall = collections.defaultdict(set); headall = collections.defaultdict(set)
    with mp.Pool(16) as pool:
        for rg in range(pf.num_row_groups):
            t = pf.read_row_group(rg, columns=["paper", "year", "date", "headline", "text"]).to_pydict()
            rows = list(zip(t["paper"], t["year"], t["date"], t["headline"], t["text"]))
            del t
            parts = [rows[i:i+20000] for i in range(0, len(rows), 20000)]
            for c, h in pool.imap_unordered(work, parts):
                for k, v in c.items(): capall[k].update(map(tuple, v))
                for k, v in h.items(): headall[k].update(map(tuple, v))
            print("row group", rg, "done; cap keys", len(capall), flush=True)
            # prune rare keys to bound memory
            for d in (capall, headall):
                for k in [k for k, v in d.items() if len(v) < 3]: del d[k]
    active = collections.defaultdict(set)
    for (p, y), docs in headall.items():
        for x in docs: active[y].add(x[0])
    with open("active_papers.tsv","w") as f:
        for y in sorted(active): f.write(f"{y}\t{len(active[y])}\n")
    for name, d in (("cap", capall), ("head", headall)):
        byp = collections.defaultdict(dict)
        for (p, y), docs in d.items():
            byp[p][y] = (len(docs), len({x[0] for x in docs}))
        out = []
        for p, ys in byp.items():
            total = sum(v[0] for v in ys.values())
            py, (pdocs, ppapers) = max(ys.items(), key=lambda kv: kv[1][1])
            if ppapers < 4: continue
            # concentration: share of all docs in peak year +/-1
            win = sum(ys.get(y, (0, 0))[0] for y in (py - 1, py, py + 1))
            out.append((p, py, ppapers, pdocs, total, round(win / total, 3)))
        out.sort(key=lambda r: (-r[2] * r[5]))
        with open(f"bursts_{name}.tsv", "w") as f:
            f.write("phrase\tpeak_year\tpeak_papers\tpeak_docs\ttotal_docs\tconcentration\n")
            for r in out: f.write("\t".join(map(str, r)) + "\n")
        print(name, len(out), "phrases written", flush=True)

if __name__ == "__main__":
    main()
