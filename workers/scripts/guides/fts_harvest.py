#!/usr/bin/env python3
"""
Topic guides, step 1a: harvest page-level hits from the live site's full-text search.

Runs every query in the topic's `fts_queries` through https://dangerouspress.org/search
(date-ascending, year-bounded) and writes one record per matching page, tagged with the
queries that found it. Uses the public site rather than D1 so it needs no Cloudflare auth
and searches the current OCR. Queries follow the site syntax: words are ANDed, "quotes"
make phrases, a trailing * is a prefix match.

Usage:
    cd workers
    python3 scripts/guides/fts_harvest.py guides/brownsville
    python3 scripts/guides/fts_harvest.py guides/brownsville --extension legacy

--extension KEY harvests only that entry of topic.json's `extensions` (its own date range
and queries) and merges the results into the existing fts_hits.jsonl. Use it to add a later
period without redoing the original harvest. `--extension aftermath` works without any
entry: it reruns the topic's queries for the years after date_to (see extension_spec).
Output:
    guides/<slug>/work/fts_hits.jsonl
"""

import argparse
import html
import json
import re
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

SITE = "https://dangerouspress.org"
CARD_RE = re.compile(
    r'<article class="search-result-card">.*?href="/papers/([^/"]+)/(\d{4}-\d{2}-\d{2})".*?'
    r'search-result-title">([^<]*)<.*?search-result-page">p\.(\d+)<.*?'
    r'search-result-excerpt">(.*?)</p>',
    re.S,
)


def fetch(url: str) -> str:
    for attempt in range(4):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "dangerouspress-guides/1.0"})
            with urllib.request.urlopen(req, timeout=60) as r:
                return r.read().decode("utf-8")
        except Exception as e:  # noqa: BLE001 - retry any network error
            if attempt == 3:
                raise
            print(f"  retry {url}: {e}", file=sys.stderr)
            time.sleep(2 * (attempt + 1))
    return ""


def harvest(query: str, y0: int, y1: int):
    page = 1
    while True:
        qs = urllib.parse.urlencode({"q": query, "from": y0, "to": y1, "sort": "date-asc", "page": page})
        body = fetch(f"{SITE}/search?{qs}")
        cards = CARD_RE.findall(body)
        if not cards:
            return
        for slug, date, title, pg, excerpt in cards:
            yield {
                "paper": slug,
                "paper_title": html.unescape(title),
                "date": date,
                "page": int(pg),
                "excerpt": html.unescape(re.sub(r"</?mark>", "", excerpt)),
            }
        page += 1
        time.sleep(0.3)


def extension_spec(topic: dict, key: str) -> dict:
    """An entry of topic.json `extensions`, or, for key "aftermath" when none is defined,
    the default: the topic's own queries for the years after date_to, through 1930 (or
    `aftermath_years` years). Every guide should look at what came after its focal period."""
    for e in topic.get("extensions", []):
        if e["key"] == key:
            return e
    if key == "aftermath":
        start = int(topic["date_to"][:4]) + 1
        end = min(1930, start - 1 + topic.get("aftermath_years", 14))
        return {"key": "aftermath", "date_from": f"{start}-01-01", "date_to": f"{end}-12-31",
                "fts_queries": topic["fts_queries"]}
    raise SystemExit(f"no extension {key!r} in topic.json")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("topic_dir", type=Path)
    ap.add_argument("--extension")
    args = ap.parse_args()
    topic_dir = args.topic_dir
    topic = json.loads((topic_dir / "topic.json").read_text())
    out = topic_dir / "work" / "fts_hits.jsonl"
    hits: dict[tuple, dict] = {}
    if args.extension:
        spec = extension_spec(topic, args.extension)
        for l in out.open():
            r = json.loads(l)
            hits[(r["paper"], r["date"], r["page"])] = r
    else:
        spec = topic
    d0, d1 = spec["date_from"], spec["date_to"]
    for q in spec["fts_queries"]:
        n = 0
        for h in harvest(q, int(d0[:4]), int(d1[:4])):
            if not (d0 <= h["date"] <= d1):
                continue
            key = (h["paper"], h["date"], h["page"])
            rec = hits.setdefault(key, {**h, "fts_queries": [], "excerpts": []})
            rec.pop("excerpt", None)
            rec["fts_queries"].append(q)
            rec["excerpts"].append(h["excerpt"])
            n += 1
        print(f"{n:6d}  {q}", flush=True)
    out.parent.mkdir(parents=True, exist_ok=True)
    with out.open("w") as f:
        for rec in sorted(hits.values(), key=lambda r: (r["date"], r["paper"], r["page"])):
            f.write(json.dumps(rec) + "\n")
    print(f"{len(hits)} unique pages -> {out}")


if __name__ == "__main__":
    main()
