#!/usr/bin/env -S uv run --script
# /// script
# dependencies = ["numpy"]
# ///
"""
Topic guides, step 2: turn page hits into article-level candidates from CURRENT OCR.

For every page found by fts_harvest.py or embed_harvest.py, fetch the page's OCR JSON
from R2 (cached under work/ocr/), split it into articles with segment.py, and keep:
  - articles matching the topic's `anchor_terms` regex (from either source), and
  - for each embedding hit, the article on the current page whose words best overlap
    the old-OCR article the embedding matched, even with no anchor term.

Usage:
    cd workers
    uv run scripts/guides/candidates.py guides/brownsville
Output: guides/<slug>/work/candidates.jsonl
"""

import json
import re
import sys
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from segment import segment_page  # noqa: E402

R2 = "https://pages.dangerouspress.org"
SITE = "https://dangerouspress.org"
WORD = re.compile(r"[a-z]{3,}")


def load_jsonl(p: Path):
    return [json.loads(l) for l in p.open()] if p.exists() else []


def get(url: str) -> str:
    req = urllib.request.Request(url, headers={"User-Agent": "dangerouspress-guides/1.0"})
    with urllib.request.urlopen(req, timeout=60) as r:
        return r.read().decode("utf-8")


R2_MAP = Path(__file__).resolve().parents[2] / "guides" / "r2_map.json"


def load_r2_map() -> tuple[dict, dict]:
    """(R2 prefix -> site slug, site slug -> [R2 prefixes]) from guides/r2_map.json
    (built by r2_map.py). One site paper can span several prefixes over its run."""
    if not R2_MAP.exists():
        sys.exit("guides/r2_map.json missing: run scripts/guides/r2_map.py first")
    to_site = json.loads(R2_MAP.read_text())
    to_r2s: dict[str, list] = {}
    for r2, slug in to_site.items():
        to_r2s.setdefault(slug, []).append(r2)
    for slug, lst in to_r2s.items():  # try the prefix equal to the slug first
        lst.sort(key=lambda r: r != slug)
    return to_site, to_r2s


def fetch_ocr(cache: Path, prefixes: list, date: str, page: int):
    """Try each candidate R2 prefix; return (data, prefix used) or (None, None)."""
    for r2 in prefixes:
        rel = f"{r2}/{date[:4]}/{date}/page_{page:02d}.json"
        f = cache / rel
        if not f.exists():
            try:
                req = urllib.request.Request(f"{R2}/{rel}", headers={"User-Agent": "dangerouspress-guides/1.0"})
                with urllib.request.urlopen(req, timeout=60) as r:
                    data = r.read()
            except Exception:  # noqa: BLE001 - 404 under this prefix; try the next
                continue
            f.parent.mkdir(parents=True, exist_ok=True)
            f.write_bytes(data)
        return json.loads(f.read_text()), r2
    print(f"  missing {prefixes[0]}/{date}/page_{page:02d}", file=sys.stderr)
    return None, None


def words(t: str) -> set:
    return set(WORD.findall(t.lower()))


def main():
    topic_dir = Path(sys.argv[1])
    topic = json.loads((topic_dir / "topic.json").read_text())
    work = topic_dir / "work"
    anchor = re.compile(topic["anchor_terms"], re.I)

    fts = load_jsonl(work / "fts_hits.jsonl")
    emb = load_jsonl(work / "embed_hits.jsonl") + load_jsonl(work / "ll_hits.jsonl")
    to_site, to_r2s = load_r2_map()
    pages = {}
    for h in fts:
        pages.setdefault((h["paper"], h["date"], h["page"]), {"fts": h, "emb": [], "r2": None})
    for h in emb:  # embedding/Longleaf hits carry R2 prefixes; key them by site slug
        key = (to_site.get(h["paper"], h["paper"]), h["date"], h["page"])
        pg = pages.setdefault(key, {"fts": None, "emb": [], "r2": None})
        pg["emb"].append(h)
        pg["r2"] = pg["r2"] or h["paper"]  # the hit tells us the exact prefix
    unknown = {h["paper"] for h in emb if h["paper"] not in to_site}
    if unknown:
        print(f"warning: R2 prefixes not in r2_map.json (rerun r2_map.py?): {sorted(unknown)}")
    print(f"{len(pages)} pages ({len(fts)} fts, {len(emb)} embedding hits incl. Longleaf)")

    keys = sorted(pages)
    with ThreadPoolExecutor(8) as ex:
        def fetch(k):
            first = [pages[k]["r2"]] if pages[k]["r2"] else []
            return fetch_ocr(work / "ocr", first + [p for p in to_r2s.get(k[0], [k[0]]) if p not in first], k[1], k[2])
        fetched = dict(zip(keys, ex.map(fetch, keys)))
    ocr = {k: v[0] for k, v in fetched.items()}
    used_r2 = {k: v[1] for k, v in fetched.items()}

    out = []
    for key in keys:
        data = ocr[key]
        if not data:
            continue
        paper, date, page = key
        arts = segment_page(data)
        keep: dict[int, set] = {}
        for i, a in enumerate(arts):
            if anchor.search(a["headline"] + " " + a["text"]):
                keep.setdefault(i, set()).add("fts" if pages[key]["fts"] else "anchor")
        for h in pages[key]["emb"]:
            ow = words(h["old_text"])
            best = max(range(len(arts)), key=lambda i: len(ow & words(arts[i]["text"])), default=None)
            if best is not None:
                keep.setdefault(best, set()).add("embed")
        for i, src in sorted(keep.items()):
            a = arts[i]
            full = a["headline"] + " " + a["text"]
            out.append({
                "id": f"{paper}/{date}/p{page}/a{i}",
                "paper": paper,
                "r2": used_r2[key],
                "paper_title": (pages[key]["fts"] or {}).get("paper_title", ""),
                "date": date,
                "page": page,
                "url": f"/papers/{paper}/{date}?page={page}",
                "headline": a["headline"],
                "text": a["text"],
                "n_words": len(a["text"].split()),
                "anchors": sorted({m.group(0).lower() for m in anchor.finditer(full)}),
                "sources": sorted(src),
            })
    with (work / "candidates.jsonl").open("w") as f:
        for r in out:
            f.write(json.dumps(r) + "\n")
    print(f"{len(out)} candidate articles -> {work / 'candidates.jsonl'}")


if __name__ == "__main__":
    main()
