#!/usr/bin/env python3
"""
Topic guides, step 5a: the key-event pass.

The read pass caps items per (paper, period), so it can skip a key piece: on the flood guide
it dropped Walter White's main NAACP report and both Wells-Barnett articles. This script finds
clusters the screen kept (core or mention) that no read batch holds and whose text matches any
of the given patterns (people, places, song titles, events), and writes them as extra read
batches numbered after the existing ones.

Usage:
    cd workers
    uv run --with numpy python3 scripts/guides/keyevent_batches.py guides/<slug> \
        -p "walter white" -p "wells.barnett" -p "mounds landing|crevasse"
Then launch read agents on the new batches as usual.
"""

import argparse
import json
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from batches import page_neighbors  # noqa: E402


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("topic_dir")
    ap.add_argument("-p", "--pattern", action="append", required=True, help="regex (case-insensitive); repeatable")
    ap.add_argument("--size", type=int, default=25)
    ap.add_argument("--neighbor-chars", type=int, default=1500)
    ap.add_argument("--max-article", type=int, default=9000)
    ap.add_argument("--dry-run", action="store_true", help="only report what would be queued")
    args = ap.parse_args()

    work = Path(args.topic_dir) / "work"
    pats = [re.compile(p, re.I) for p in args.pattern]
    cands = {c["id"]: c for c in map(json.loads, (work / "candidates.jsonl").open())}
    clusters = {c["id"]: c for c in map(json.loads, (work / "clusters.jsonl").open())}
    screened = {}
    for f in sorted((work / "screen_out").glob("*.json")):
        for t in json.loads(f.read_text()):
            screened[t["id"]] = t["relevance"]
    bdir = work / "read_batches"
    queued = set()
    for f in bdir.glob("*.jsonl"):
        queued |= {json.loads(l)["id"] for l in f.open()}

    want = []
    for cid, c in clusters.items():
        if cid in queued or screened.get(cid) not in ("core", "mention"):
            continue
        text = cands.get(cid, c).get("text", "")
        hits = [p.pattern for p in pats if p.search(text)]
        if hits:
            want.append((c, hits))
    want.sort(key=lambda x: (x[0]["date"], x[0]["paper"], x[0]["page"]))
    for c, hits in want:
        print(f"  {c['id']}  [{', '.join(hits)}]")
    if args.dry_run or not want:
        print(f"{len(want)} unread key-event items" + (" (dry run)" if args.dry_run else ""))
        return

    start = max((int(f.stem) + 1 for f in bdir.glob("*.jsonl")), default=0)
    items = []
    for c, _ in want:
        before, after = page_neighbors(work, c, args.neighbor_chars)
        items.append({"id": c["id"], "paper": c["paper"], "date": c["date"], "page": c["page"],
                      "reprinted_in": [p for p in c["cluster_papers"] if p != c["paper"]],
                      "headline": c["headline"], "text": c["text"][:args.max_article],
                      "page_text_before": before, "page_text_after": after})
    n = 0
    for n, i in enumerate(range(0, len(items), args.size), 1):
        with (bdir / f"{start + n - 1:03d}.jsonl").open("w") as f:
            for it in items[i:i + args.size]:
                f.write(json.dumps(it, ensure_ascii=False) + "\n")
    print(f"{len(items)} items -> {n} batches in {bdir} (starting at {start:03d})")


if __name__ == "__main__":
    main()
