#!/usr/bin/env python3
"""
Topic guides, step 4: merge screen + read output into one curation table.

Joins work/clusters.jsonl with work/screen_out/*.json and work/read_out/*.json, assigns
periods from topic.json, writes work/triaged.jsonl (every cluster, with whatever labels it
has), and prints a per-period summary of read-pass core items by quality.

Usage:
    cd workers
    python3 scripts/guides/merge.py guides/brownsville
"""

import json
import sys
from collections import Counter
from pathlib import Path


def load_dir(d: Path) -> dict:
    out = {}
    for f in sorted(d.glob("*.json")):
        for t in json.loads(f.read_text()):
            out[t["id"]] = t
    return out


def main():
    topic_dir = Path(sys.argv[1])
    topic = json.loads((topic_dir / "topic.json").read_text())
    work = topic_dir / "work"
    clusters = [json.loads(l) for l in (work / "clusters.jsonl").open()]
    screen, read = load_dir(work / "screen_out"), load_dir(work / "read_out")
    # Re-running dedupe can change which member represents a cluster, so a label may sit on
    # any member's id. Re-key labels to the cluster representative.
    rep = {m["id"]: c["id"] for c in clusters for m in c["members"]}
    for name, d in (("screen", screen), ("read", read)):
        unknown = [i for i in d if i not in rep]
        if unknown:
            print(f"warning: {len(unknown)} {name} ids not in any cluster, e.g. {unknown[:3]}")
        for i in list(d):
            if i in rep and rep[i] != i and rep[i] not in d:
                d[rep[i]] = {**d.pop(i), "id": rep[i], "labeled_as": i}

    def period(date):
        return next((p["key"] for p in topic["periods"] if p["from"] <= date <= p["to"]), None)

    rows = []
    for c in clusters:
        r = {k: v for k, v in c.items() if k != "text"}
        r["period"] = period(c["date"])
        if c["id"] in screen:
            r["screen_relevance"] = screen[c["id"]]["relevance"]
            r["screen_genre"] = screen[c["id"]].get("genre")
        if c["id"] in read:
            r.update({k: v for k, v in read[c["id"]].items() if k != "id"})
            r["read"] = True
        rows.append(r)
    with (work / "triaged.jsonl").open("w") as f:
        for r in rows:
            f.write(json.dumps(r, ensure_ascii=False) + "\n")

    print(f"{len(rows)} clusters; screened {len(screen)}; read {len(read)}")
    print("screen:", dict(Counter(r.get("screen_relevance") for r in rows)))
    readrows = [r for r in rows if r.get("read")]
    print("read:", dict(Counter(r["relevance"] for r in readrows)))
    for p in topic["periods"]:
        pr = [r for r in readrows if r["period"] == p["key"] and r["relevance"] == "core"]
        q = Counter(r["quality"] for r in pr)
        print(f"  {p['key']:10s} core={len(pr):4d}  q3={q[3]:3d} q2={q[2]:3d}  papers={len({r['paper'] for r in pr})}")


if __name__ == "__main__":
    main()
