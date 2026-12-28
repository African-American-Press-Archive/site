#!/usr/bin/env python3
"""
Topic guides, step 1c: semantic recall over ALL pages via the Longleaf search server.

The Longleaf index (Qwen3-Embedding-4B, one vector per article chunk, every page of every
paper) is far better recall than the front-page embeddings in embed_harvest.py. See
"Longleaf Embeddings Updating and Searching.md" at the repo root for starting the server
(`sbatch run_server.sl` in /work/users/n/c/ncaren/klansmen, ~5 min to load) and for the
rule not to search while an index rebuild is running.

Sends each query in topic.json `embed_queries` (plus `ll_queries` if present) to /dense,
and each pattern in `ll_regex` ({name: regex}, case-insensitive, over the full current OCR
text) to /regex. Regex is the keyword engine to trust: it covers every OCR'd page, while the
site's search index can lag the current OCR, and it finds stories the segmenter merged into
an unrelated article, whose embeddings point elsewhere ("KILL FIVE NEGROES" inside a Vatican
story on Wisconsin Weekly Advocate, 1903-06-04, p. 3). Hits are
restricted to the topic window (or an extension's window). All hits are merged into
work/ll_hits.jsonl in the same shape as embed_hits.jsonl, so candidates.py treats them alike.
The paper names in the index are R2 prefixes; candidates.py maps them to site slugs.

Usage:
    cd workers
    python3 scripts/guides/ll_harvest.py guides/<slug> [--k 150] [--extension aftermath]
"""

import argparse
import json
import subprocess
import sys
import time
from pathlib import Path
from urllib.parse import urlencode

ADDR_FILE = "/work/users/n/c/ncaren/klansmen/server_address.txt"


def dense(q: str, k: int, d0: str, d1: str, caller: str) -> list:
    params = urlencode({"q": q, "k": k, "date_min": d0, "date_max": d1, "paper": "", "caller": caller})
    cmd = f"curl -s --max-time 900 \"http://$(cat {ADDR_FILE} | tr -d '\\n')/dense?{params}\""
    for attempt in range(5):
        out = subprocess.run(["ssh", "-o", "BatchMode=yes", "longleaf", cmd], capture_output=True, text=True)
        if out.returncode == 0 and out.stdout.strip():
            res = json.loads(out.stdout)
            if isinstance(res, dict) and "error" in res:
                sys.exit(f"server error: {res['error']}")
            return res
        time.sleep(5 * (attempt + 1))
    sys.exit("search server unreachable; is run_server.sl running and ready?")


def regex(pattern: str, limit: int, d0: str, d1: str, caller: str) -> list:
    params = urlencode({"pattern": pattern, "limit": limit, "date_min": d0, "date_max": d1, "paper": "", "caller": caller})
    cmd = f"curl -s --max-time 900 \"http://$(cat {ADDR_FILE} | tr -d '\\n')/regex?{params}\""
    for attempt in range(5):
        out = subprocess.run(["ssh", "-o", "BatchMode=yes", "longleaf", cmd], capture_output=True, text=True)
        if out.returncode == 0 and out.stdout.strip():
            body = json.loads(out.stdout)
            if "error" in body:
                sys.exit(f"server error on /{pattern}/: {body['error']}")
            if body["total_matches"] > body["returned"]:
                print(f"  WARNING: /{pattern}/ matched {body['total_matches']}, returned {body['returned']}; raise --limit or narrow it")
            return body["results"]
        time.sleep(5 * (attempt + 1))
    sys.exit("search server unreachable; is run_server.sl running and ready?")


def window(topic: dict, extension: str | None) -> tuple[str, str]:
    if not extension:
        return topic["date_from"], topic["date_to"]
    from fts_harvest import extension_spec  # same aftermath rules as the FTS harvest
    spec = extension_spec(topic, extension)
    return spec["date_from"], spec["date_to"]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("topic_dir", type=Path)
    ap.add_argument("--k", type=int, default=150)
    ap.add_argument("--extension")
    ap.add_argument("--regex-limit", type=int, default=5000)
    ap.add_argument("--regex-only", action="store_true", help="skip the dense queries")
    args = ap.parse_args()
    sys.path.insert(0, str(Path(__file__).parent))
    topic = json.loads((args.topic_dir / "topic.json").read_text())
    d0, d1 = window(topic, args.extension)
    queries = topic["embed_queries"] + topic.get("ll_queries", [])
    out = args.topic_dir / "work" / "ll_hits.jsonl"
    hits = {}
    if out.exists():
        for l in out.open():
            r = json.loads(l)
            hits[r["chunk_id"]] = r
    caller = f"topic-guide:{topic['slug']}"
    for name, pat in topic.get("ll_regex", {}).items():
        res = regex(pat, args.regex_limit, d0, d1, caller)
        for r in res:
            rec = hits.setdefault(r["chunk_id"], {
                "chunk_id": r["chunk_id"], "paper": r["paper"], "date": r["date"], "page": int(r["page"]),
                "old_headline": r.get("headline", ""), "old_text": r.get("text", "")[:3000],
                "embed_queries": [], "embed_score": 0.0, "source": "longleaf",
            })
            tag = f"regex:{name}"
            if tag not in rec["embed_queries"]:
                rec["embed_queries"].append(tag)
        print(f"{len(res):5d}  regex:{name}", flush=True)
    for q in ([] if args.regex_only else queries):
        res = dense(q, args.k, d0, d1, caller)
        for r in res:
            rec = hits.setdefault(r["chunk_id"], {
                "chunk_id": r["chunk_id"], "paper": r["paper"], "date": r["date"], "page": int(r["page"]),
                "old_headline": r.get("headline", ""), "old_text": r.get("text", "")[:3000],
                "embed_queries": [], "embed_score": 0.0, "source": "longleaf",
            })
            if q not in rec["embed_queries"]:
                rec["embed_queries"].append(q)
            rec["embed_score"] = max(rec["embed_score"], round(float(r["score"]), 4))
        print(f"{len(res):5d}  {q[:80]}", flush=True)
    out.parent.mkdir(parents=True, exist_ok=True)
    with out.open("w") as f:
        for r in sorted(hits.values(), key=lambda r: (r["date"], r["paper"], r["page"])):
            f.write(json.dumps(r) + "\n")
    print(f"{len(hits)} unique chunks ({d0}..{d1}) -> {out}")


if __name__ == "__main__":
    main()
