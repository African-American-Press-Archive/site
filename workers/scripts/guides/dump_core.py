#!/usr/bin/env python3
"""
Topic guides, step 5: print the read pass's core items for one period, for curation.

Usage:
    cd workers
    python3 scripts/guides/dump_core.py guides/<slug> <period-key> [--min-quality 2]
One line per item: id, quality, genre/origin, cluster size, cleaned headline, description, notes.
"""

import argparse
import json
from pathlib import Path


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("topic_dir")
    ap.add_argument("period")
    ap.add_argument("--min-quality", type=int, default=2)
    ap.add_argument("--width", type=int, default=300)
    args = ap.parse_args()
    for line in (Path(args.topic_dir) / "work" / "triaged.jsonl").open():
        r = json.loads(line)
        if r["period"] != args.period or not r.get("read") or r.get("relevance") != "core":
            continue
        if (r.get("quality") or 0) < args.min_quality:
            continue
        s = (f"{r['id']} q{r.get('quality')} [{r.get('genre')}/{r.get('origin')}] x{r['cluster_size']} | "
             f"{r.get('headline', '')[:60]} | {r.get('description', '')}"
             + (f" || {r['notes'][:90]}" if r.get("notes") else ""))
        print(s[:args.width])


if __name__ == "__main__":
    main()
