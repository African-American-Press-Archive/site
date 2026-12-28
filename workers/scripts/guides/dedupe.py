#!/usr/bin/env python3
"""
Topic guides, step 2b: filter candidates by evidence tier and fold reprints into clusters.

Tiers (regexes in topic.json `tiers`, checked in order; first match wins):
  A  a specific topic phrase (e.g. "Twenty-fifth Infantry", "Mingo Sanders")
  B  the place name plus context words (soldier, Roosevelt, ...)
  C  a key person plus context (Foraker + soldiers/colored/...)
  E  no keyword, found only by embeddings
Articles with no tier are dropped.

Reprints: two articles are the same text if they share >= `--min-shared` 6-word shingles
and those cover >= `--containment` of the shorter one, AND their dates are within
`--days` of each other (wire copy and exchanges run within weeks). Clusters come from union-find.
The representative is the earliest copy, with ties going to the longer text.

Usage:
    cd workers
    python3 scripts/guides/dedupe.py guides/brownsville
Output: guides/<slug>/work/clusters.jsonl  (one line per cluster: rep + members)
"""

import argparse
import json
import re
from collections import Counter, defaultdict
from datetime import date
from pathlib import Path

WORDS = re.compile(r"[a-z]+")


def shingles(text: str, n: int = 6) -> set:
    w = WORDS.findall(text.lower())
    return {" ".join(w[i:i + n]) for i in range(max(1, len(w) - n + 1))}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("topic_dir", type=Path)
    ap.add_argument("--days", type=int, default=45)
    ap.add_argument("--min-shared", type=int, default=8)
    ap.add_argument("--containment", type=float, default=0.3)
    args = ap.parse_args()
    topic = json.loads((args.topic_dir / "topic.json").read_text())
    work = args.topic_dir / "work"
    tiers = [(t["tier"], [re.compile(p, re.I) for p in t["all"]]) for t in topic["tiers"]]

    keep = []
    for r in map(json.loads, (work / "candidates.jsonl").open()):
        full = r["headline"] + " " + r["text"]
        r["tier"] = next((name for name, pats in tiers if all(p.search(full) for p in pats)), None)
        if r["tier"] is None and "embed" in r["sources"]:
            r["tier"] = "E"
        if r["tier"]:
            keep.append(r)
    print("tiers:", dict(Counter(r["tier"] for r in keep)), f"({len(keep)} kept)")

    S = [shingles(r["text"]) for r in keep]
    D = [date.fromisoformat(r["date"]).toordinal() for r in keep]
    inv = defaultdict(list)
    for i, s in enumerate(S):
        for g in s:
            inv[g].append(i)
    shared = Counter()
    for ids in inv.values():
        if 1 < len(ids) < 80:  # very common shingles are boilerplate, not evidence
            for a in ids:
                for b in ids:
                    if a < b and abs(D[a] - D[b]) <= args.days:
                        shared[(a, b)] += 1
    par = list(range(len(keep)))

    def find(x):
        while par[x] != x:
            par[x] = par[par[x]]
            x = par[x]
        return x

    for (a, b), n in shared.items():
        if n >= args.min_shared and n / min(len(S[a]), len(S[b])) >= args.containment:
            par[find(a)] = find(b)

    groups = defaultdict(list)
    for i in range(len(keep)):
        groups[find(i)].append(keep[i])
    tier_rank = {"A": 0, "B": 1, "C": 2, "E": 3}
    out = []
    for members in groups.values():
        members.sort(key=lambda r: (r["date"], -r["n_words"]))
        rep = members[0]
        out.append({
            **rep,
            "tier": min((m["tier"] for m in members), key=tier_rank.get),
            "cluster_size": len(members),
            "cluster_papers": sorted({m["paper"] for m in members}),
            "members": [{"id": m["id"], "paper": m["paper"], "date": m["date"], "url": m["url"]} for m in members],
        })
    out.sort(key=lambda r: (r["date"], r["paper"], r["page"]))
    with (work / "clusters.jsonl").open("w") as f:
        for r in out:
            f.write(json.dumps(r) + "\n")
    sizes = Counter(min(r["cluster_size"], 10) for r in out)
    print(f"{len(out)} clusters -> {work / 'clusters.jsonl'}; size histogram (10 = 10+): {dict(sorted(sizes.items()))}")
    for r in sorted(out, key=lambda r: -r["cluster_size"])[:8]:
        print(f"  {r['cluster_size']:3d}  {r['date']} {r['paper']:28s} {r['headline'][:60]!r}")


if __name__ == "__main__":
    main()
