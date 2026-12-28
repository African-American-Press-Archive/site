#!/usr/bin/env python3
"""
Rank burst phrases from bursts.py by share of the papers active in their peak year.

Usage:  python3 rank_bursts.py bursts_cap.tsv active_papers.tsv [--from 1900 --to 1914]
        [--min-share 0.35] [--min-conc 0.75] [--min-docs 12]
Drops patent-medicine and ad phrases. Read the top of the list for names and events you don't
recognize, then score them with scout.py.
"""
import argparse, csv, re
JUNK = re.compile(r"pomade|hair|scalp|remedy|cure|syrup|pill|kidney|druggist|tonic|medicine|sarsaparilla|"
                  r"pinkham|cardui|catarrh|bottle|dandruff|liver|rheumat|soap|ointment|ozon|doan|peruna|"
                  r"grocer|coffee|stomach|blood|nerve|cough|women|sick|trial box|free|catalog", re.I)
TITLES = re.compile(r"^(Governor|Senator|Secretary|President|Judge|General|Mayor|Attorney|Postmaster|Admiral|"
                    r"Commissioner|Bishop|Captain|Colonel|Congressman|Mrs|Rev|Professor|Dr) ")
ap = argparse.ArgumentParser()
ap.add_argument("tsv"); ap.add_argument("active")
ap.add_argument("--from", dest="y0", type=int, default=1895); ap.add_argument("--to", dest="y1", type=int, default=1930)
ap.add_argument("--min-share", type=float, default=0.35); ap.add_argument("--min-conc", type=float, default=0.75)
ap.add_argument("--min-docs", type=int, default=12); ap.add_argument("--keep-titles", action="store_true")
a = ap.parse_args()
act = {int(y): int(n) for y, n in (l.split() for l in open(a.active))}
out = []
for r in csv.DictReader(open(a.tsv), delimiter="\t"):
    y = int(r["peak_year"])
    if not (a.y0 <= y <= a.y1) or JUNK.search(r["phrase"]) or (not a.keep_titles and TITLES.search(r["phrase"])):
        continue
    share = int(r["peak_papers"]) / max(act.get(y, 1), 1)
    if share >= a.min_share and float(r["concentration"]) >= a.min_conc and int(r["total_docs"]) >= a.min_docs:
        out.append((share, r, y))
for share, r, y in sorted(out, key=lambda x: -x[0]):
    print(f"{r['phrase'][:42]:42s} {y} papers={r['peak_papers']:>3}/{act[y]:<3} share={share:.2f} docs={r['total_docs']:>5}")
