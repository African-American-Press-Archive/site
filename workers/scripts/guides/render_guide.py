#!/usr/bin/env python3
"""
Topic guides, step 5: render the curated selection to guide.md (and guide.json).

guides/<slug>/selection.json is the curator's file: an intro, per-period context, and the
chosen entries. Each entry needs only an `id`. Any other field (headline, description, note)
overrides the value from work/triaged.jsonl. Paper names and places come from the live
site (cached in work/papers.json).

guide.json is the structured version, meant for a Worker template later. guide.md is for review.

Usage:
    cd workers
    python3 scripts/guides/render_guide.py guides/brownsville
"""

import html
import json
import re
import sys
import urllib.request
from datetime import date
from pathlib import Path

SITE = "https://dangerouspress.org"
WORDS = re.compile(r"[a-z]{3,}")


def find_region(work: Path, cand: dict, clean_headline: str = "", quote: str = "") -> int | None:
    """Index (into the page's raw OCR `regions`, as the viewer numbers them) of the region
    where the article starts: the headline region if one matches, else the region that
    best overlaps the article's opening text. Links use it as ?region=N."""
    f = work / "ocr" / cand.get("r2", cand["paper"]) / cand["date"][:4] / cand["date"] / f"page_{cand['page']:02d}.json"
    if not f.exists():
        return None
    regions = json.loads(f.read_text()).get("regions", [])
    norm = lambda t: " ".join(WORDS.findall(t.lower()))
    # 1. The read pass's cleaned headline: best word overlap with a region's first line.
    #    Checked first because segmentation sometimes merges pieces, so the candidate's raw
    #    headline (or masthead) can belong to a different article than the one described.
    stems = lambda t: {w[:5] for w in WORDS.findall(t.lower())}  # crude stems absorb OCR/possessive noise
    want = stems(clean_headline)
    if len(want) >= 2:
        best, best_score = None, 0.5
        for i, r in enumerate(regions):
            first = (r.get("text", "").strip().split("\n") or [""])[0]
            have = stems(first)
            score = len(want & have) / len(want | have) if have else 0
            if score > best_score:
                best, best_score = i, score
        if best is not None:
            return best
    # 2. The read pass's quote is copied from the described piece, so its region is inside it.
    q = norm(quote)[:50]
    if len(q) > 25:
        for i, r in enumerate(regions):
            if q in norm(r.get("text", "")):
                return i
    # 3. The article text is the segmenter's concatenation of region texts, so the earliest
    #    body region found in it is where the article starts. Skip page furniture (doc_title).
    body = norm(cand["text"])
    best, best_pos = None, None
    for i, r in enumerate(regions):
        t = norm(r.get("text", ""))
        if len(t) < 40 or r.get("label") == "doc_title":
            continue
        pos = body.find(t[:60])
        if pos >= 0 and (best_pos is None or pos < best_pos):
            best, best_pos = i, pos
    return best
    # The article text is the segmenter's concatenation of region texts, so the region
    # whose text appears earliest in it is where the article starts.
    body = norm(cand["text"])
    best, best_pos = None, None
    for i, r in enumerate(regions):
        t = norm(r.get("text", ""))
        if len(t) < 20:
            continue
        pos = body.find(t[:60])
        if pos >= 0 and (best_pos is None or pos < best_pos):
            best, best_pos = i, pos
    return best


def paper_info(work: Path, slugs: set) -> dict:
    cache = work / "papers.json"
    info = json.loads(cache.read_text()) if cache.exists() else {}
    for s in sorted(slugs - set(info)):
        req = urllib.request.Request(f"{SITE}/papers/{s}", headers={"User-Agent": "dangerouspress-guides/1.0"})
        body = urllib.request.urlopen(req, timeout=60).read().decode("utf-8")
        title = re.search(r"<title>(.*?) — Dangerous Press", body)
        place = next((m for m in re.finditer(r">([A-Z][A-Za-z. ]+, [A-Z][A-Za-z. ]+)</", body)
                      if not re.search(r"Library|Chronicling|Archive", m.group(1))), None)
        info[s] = {"title": html.unescape(title.group(1)) if title else s,
                   "place": place.group(1) if place else ""}
    cache.write_text(json.dumps(info, indent=1, sort_keys=True))
    return info


SMALL = {"a", "an", "and", "as", "at", "by", "for", "in", "of", "on", "or", "the", "to"}


def headline_case(h: str) -> str:
    """Old headlines are often set in capitals; render those in title case."""
    h = h.strip().rstrip(".")
    if not h.isupper():
        return h
    words = h.lower().split()
    return " ".join(w if (i and w in SMALL) else w[:1].upper() + w[1:] for i, w in enumerate(words))


def fmt_date(d: str) -> str:
    x = date.fromisoformat(d)
    return f"{x.strftime('%b.')} {x.day}, {x.year}".replace("May.", "May").replace("Jun.", "June").replace("Jul.", "July").replace("Sep.", "Sept.")


def main():
    topic_dir = Path(sys.argv[1])
    topic = json.loads((topic_dir / "topic.json").read_text())
    sel = json.loads((topic_dir / "selection.json").read_text())
    work = topic_dir / "work"
    tri = {r["id"]: r for r in map(json.loads, (work / "triaged.jsonl").open())}

    # Re-clustering can change which copy represents a cluster; resolve picks through membership.
    rep = {}
    for c in map(json.loads, (work / "clusters.jsonl").open()):
        for m in c["members"]:
            rep[m["id"]] = c["id"]
    for p in sel["periods"]:
        for e in p["entries"]:
            if e["id"] not in tri and rep.get(e["id"]) in tri:
                print(f"  {e['id']} -> cluster representative {rep[e['id']]}")
                e["id"] = rep[e["id"]]
    missing = [e["id"] for p in sel["periods"] for e in p["entries"] if e["id"] not in tri]
    wanted = {e["id"] for p in sel["periods"] for e in p["entries"]}
    cands = {c["id"]: c for c in map(json.loads, (work / "candidates.jsonl").open()) if c["id"] in wanted}
    if missing:
        sys.exit(f"ids not in triaged.jsonl: {missing}")
    papers = paper_info(work, {tri[e["id"]]["paper"] for p in sel["periods"] for e in p["entries"]})
    labels = {p["key"]: p["label"] for p in topic["periods"]}

    seen = set()
    out = {"slug": topic["slug"], "title": topic["title"], "intro": sel["intro"], "periods": []}
    for p in sel["periods"]:
        entries = []
        for e in p["entries"]:
            if e["id"] in seen:  # two picks can resolve to the same cluster
                print(f"  duplicate pick dropped: {e['id']}")
                continue
            seen.add(e["id"])
            r = tri[e["id"]]
            others = [x for x in r.get("cluster_papers", []) if x != r["paper"]]
            if "region" in e:  # curator override, e.g. when the item is a passage inside a longer report
                region = e["region"]
            else:
                region = find_region(work, cands[r["id"]], e.get("headline", r.get("headline", "")), r.get("quote", "")) if r["id"] in cands else None
            url = f"{SITE}/papers/{r['paper']}/{r['date']}?page={r['page']}" + (f"&region={region}" if region is not None else "")
            entries.append({
                "id": r["id"], "paper": r["paper"], "paper_title": papers[r["paper"]]["title"],
                "place": papers[r["paper"]]["place"], "date": r["date"], "page": r["page"],
                "url": url, "region": region,
                "headline": headline_case(e.get("headline", r.get("headline", ""))),
                "genre": r.get("genre", ""), "description": e.get("description", r.get("description", "")),
                "note": e.get("note", ""), "also_in": len(others),
            })
        entries.sort(key=lambda x: (x["date"], x["paper"]))
        out["periods"].append({"key": p["key"], "label": labels[p["key"]], "context": p["context"], "entries": entries})
    if sel.get("about"):  # closing notes: how the selection was made, names to search, look-alikes
        out["about"] = sel["about"]
    (topic_dir / "guide.json").write_text(json.dumps(out, indent=1, ensure_ascii=False))

    md = [f"# {out['title']}", "", out["intro"], ""]
    for p in out["periods"]:
        md += [f"## {p['label']}", "", p["context"], ""]
        for e in p["entries"]:
            head = f"“{e['headline']}” " if e["headline"] else ""
            where = f"*{e['paper_title']}*" + (f" ({e['place']})" if e["place"] else "")
            extra = f" Also printed in {e['also_in']} other paper{'s' if e['also_in'] > 1 else ''}." if e["also_in"] else ""
            note = f" {e['note']}" if e["note"] else ""
            md.append(f"- {where}, [{fmt_date(e['date'])}, p. {e['page']}]({e['url']}). {head}— {e['description']}{extra}{note}")
        md.append("")
    if out.get("about"):
        md += ["## About this guide", "", out["about"], ""]
    n = sum(len(p["entries"]) for p in out["periods"])
    (topic_dir / "guide.md").write_text("\n".join(md))
    print(f"{n} entries, {len({e['paper'] for p in out['periods'] for e in p['entries']})} papers -> guide.md, guide.json")


if __name__ == "__main__":
    main()
