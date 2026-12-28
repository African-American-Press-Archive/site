#!/usr/bin/env python3
"""
Topic guides, step 5b: audit guide links.

Each entry links to /papers/<slug>/<date>?page=N&region=I. This flags entries whose region
(and the next `--window` regions) never match the topic pattern, which usually means the link
lands on an ad, a masthead or a neighbouring story. For each flagged entry it also lists the
regions on that page that do match, so you can pick one and set `"region": I` in selection.json.

Usage:
    cd workers
    python3 scripts/guides/audit_regions.py guides/<slug> -p "firem|strike|railroad|brotherhood"
"""

import argparse
import json
import re
from pathlib import Path


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("topic_dir")
    ap.add_argument("-p", "--pattern", required=True, help="regex for the topic's key words")
    ap.add_argument("--window", type=int, default=2)
    args = ap.parse_args()
    work = Path(args.topic_dir) / "work"
    pat = re.compile(args.pattern, re.I)
    guide = json.loads((Path(args.topic_dir) / "guide.json").read_text())
    cands = {c["id"]: c for c in map(json.loads, (work / "candidates.jsonl").open())}
    flagged = 0
    for p in guide["periods"]:
        for e in p["entries"]:
            c = cands.get(e["id"])
            if not c:
                continue
            f = work / "ocr" / c.get("r2", c["paper"]) / c["date"][:4] / c["date"] / f"page_{c['page']:02d}.json"
            if not f.exists():
                print(f"NO OCR   {e['id']}")
                continue
            regs = json.loads(f.read_text()).get("regions", [])
            if e.get("region") is None:
                print(f"NO REGION {e['id']}")
                flagged += 1
                continue
            win = " ".join(regs[k].get("text", "") for k in range(e["region"], min(len(regs), e["region"] + args.window)))
            if pat.search(win):
                continue
            flagged += 1
            first = re.sub(r"\s+", " ", regs[e["region"]].get("text", ""))[:100]
            print(f"CHECK    {e['id']} region={e['region']} | {first}")
            for i, r in enumerate(regs):
                if pat.search(r.get("text", "")):
                    print(f"           candidate region {i} [{r.get('label')}] {re.sub(r'\s+', ' ', r['text'])[:110]}")
    print(f"{flagged} entries to check")


if __name__ == "__main__":
    main()
