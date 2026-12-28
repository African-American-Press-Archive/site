#!/usr/bin/env python3
"""
Topic guides: validate subagent output against its batches; gather gaps into a fix-up batch.

Agents (Haiku especially) sometimes skip lines or garble ids while reporting a full count.
For every work/<mode>_batches/NNN.jsonl this checks work/<mode>_out/NNN.json, drops ids not in
the batch, and (with --fixup) writes all missing items to a new batch numbered after the last
one, to be rerun (preferably on Sonnet).

Usage:
    cd workers
    python3 scripts/guides/check_out.py guides/<slug> screen [--fixup] [--recheck-no [NNN ...]]
"""

import argparse
import json
from pathlib import Path


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("topic_dir", type=Path)
    ap.add_argument("mode", choices=["screen", "read"])
    ap.add_argument("--fixup", action="store_true")
    ap.add_argument("--recheck-no", nargs="*", metavar="NNN",
                    help="also put every item labeled 'no' in these batches (all batches if none given) "
                         "into the fix-up batches, for a second opinion from a stronger model. Later "
                         "batches override earlier labels at merge time.")
    ap.add_argument("--size", type=int, default=200)
    args = ap.parse_args()
    work = args.topic_dir / "work"
    bdir, odir = work / f"{args.mode}_batches", work / f"{args.mode}_out"
    missing, pending = [], []
    for b in sorted(bdir.glob("*.jsonl")):
        items = [json.loads(l) for l in b.open()]
        ids = {it["id"] for it in items}
        o = odir / f"{b.stem}.json"
        if not o.exists():
            pending.append(b.stem)
            continue
        out = json.loads(o.read_text())
        kept = [t for t in out if t.get("id") in ids]
        seen = {t["id"] for t in kept}
        gap = [it for it in items if it["id"] not in seen]
        dropped = len(out) - len(kept)
        if dropped:
            o.write_text(json.dumps(kept, indent=1))
        if gap or dropped:
            print(f"{b.stem}: {len(seen)}/{len(ids)} labeled, {len(gap)} missing, {dropped} unknown ids dropped")
        missing += gap
        if args.recheck_no is not None and (not args.recheck_no or b.stem in args.recheck_no):
            no = {t["id"] for t in kept if t.get("relevance") == "no"}
            missing += [it for it in items if it["id"] in no]
    if pending:
        print(f"no output yet: {', '.join(pending)}")
    print(f"total missing: {len(missing)}")
    if args.fixup and missing:
        n = max(int(f.stem) for f in bdir.glob("*.jsonl")) + 1
        for k, i in enumerate(range(0, len(missing), args.size)):
            with (bdir / f"{n + k:03d}.jsonl").open("w") as f:
                for it in missing[i:i + args.size]:
                    f.write(json.dumps(it, ensure_ascii=False) + "\n")
            print(f"fix-up batch -> {bdir / f'{n + k:03d}.jsonl'}")


if __name__ == "__main__":
    main()
