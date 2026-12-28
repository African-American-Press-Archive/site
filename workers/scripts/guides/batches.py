#!/usr/bin/env python3
"""
Topic guides, step 3: bundle clusters into JSONL batch files for subagent passes.

Two modes:
  screen  short snippet (headline + window around the first anchor term) for a quick
          core/mention/no relevance screen. Large batches, cheap.
  read    full article text plus the neighbouring articles on the same page (from the
          cached OCR) for items the screen kept, so the agent can repair segmentation
          splits and write a description. Small batches.

One item per line, so agents can page through with Read.

Usage:
    cd workers
    python3 scripts/guides/batches.py guides/brownsville screen [--size 250]
    python3 scripts/guides/batches.py guides/brownsville read   [--size 25]
Output: guides/<slug>/work/<mode>_batches/NNN.jsonl
        (agents write to work/<mode>_out/NNN.json)
"""

import argparse
import json
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from segment import segment_page  # noqa: E402


def window(text: str, anchor: re.Pattern, n: int) -> str:
    text = re.sub(r"\s+", " ", text)
    if len(text) <= n:
        return text
    m = anchor.search(text)
    start = max(0, (m.start() if m else 0) - n // 3)
    return ("…" if start else "") + text[start:start + n] + "…"


def page_neighbors(work: Path, r: dict, chars: int) -> tuple[str, str]:
    f = work / "ocr" / r.get("r2", r["paper"]) / r["date"][:4] / r["date"] / f"page_{r['page']:02d}.json"
    arts = segment_page(json.loads(f.read_text()))
    i = int(r["id"].rsplit("/a", 1)[1])
    fmt = lambda a: ((a["headline"] + "\n") if a["headline"] else "") + a["text"]
    before = fmt(arts[i - 1])[-chars:] if i > 0 else ""
    after = fmt(arts[i + 1])[:chars] if i + 1 < len(arts) else ""
    return before, after


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("topic_dir", type=Path)
    ap.add_argument("mode", choices=["screen", "read"])
    ap.add_argument("--size", type=int)
    ap.add_argument("--snippet", type=int, default=900)
    ap.add_argument("--neighbor-chars", type=int, default=1500)
    ap.add_argument("--max-article", type=int, default=9000)
    ap.add_argument("--only-new", action="store_true",
                    help="skip items already labeled in work/<mode>_out/ and append numbered batches "
                         "after the existing ones (for incremental reruns)")
    ap.add_argument("--relevance", default="core",
                    help="read mode: screen labels to read, comma-separated (e.g. core,mention for a "
                         "thin aftermath period, where passing references are the memory signal)")
    ap.add_argument("--periods", help="read mode: comma-separated period keys to include (default: all)")
    ap.add_argument("--focus-share", type=float, default=0.15,
                    help="read mode: a paper with at least this share of a period's core items "
                         "(and at least 2x the cap) is a focus paper and gets 3x the cap")
    ap.add_argument("--per-paper-period", type=int, default=8,
                    help="read mode: cap on items per (paper, period), so no one paper dominates")
    args = ap.parse_args()
    topic = json.loads((args.topic_dir / "topic.json").read_text())
    # Center screen snippets on `snippet_terms` when given: strong topic patterns, so a story the
    # segmenter merged into an unrelated article isn't hidden behind a weak anchor word earlier on.
    anchor = re.compile(topic.get("snippet_terms") or topic["anchor_terms"], re.I)
    work = args.topic_dir / "work"
    clusters = [json.loads(l) for l in (work / "clusters.jsonl").open()]

    def labeled(mode):
        out = set()
        for f in (work / f"{mode}_out").glob("*.json"):
            out |= {t["id"] for t in json.loads(f.read_text())}
        return out

    if args.mode == "screen":
        size = args.size or 250
        items = [{"id": r["id"], "paper": r["paper"], "date": r["date"],
                  "headline": re.sub(r"\s+", " ", r["headline"])[:150],
                  "snippet": window(r["text"], anchor, args.snippet)} for r in clusters]
    else:
        size = args.size or 25
        screened = {}
        for f in sorted((work / "screen_out").glob("*.json")):
            for t in json.loads(f.read_text()):
                screened[t["id"]] = t
        # Within each (paper, period) prefer the paper's own voice (editorials, letters,
        # speeches, resolutions, poems) over news, then widely reprinted items, then longer ones.
        voice = {"editorial", "letter", "speech_sermon", "resolution", "poem", "cartoon_caption"}
        period = lambda d: next((p["key"] for p in topic["periods"] if p["from"] <= d <= p["to"]), "")
        groups = {}
        for r in clusters:
            s = screened.get(r["id"])
            if args.periods and period(r["date"]) not in args.periods.split(","):
                continue
            if s and s["relevance"] in args.relevance.split(",") and r["n_words"] >= 40:
                groups.setdefault((r["paper"], period(r["date"])), []).append((s, r))
        # Focus papers: a paper carrying a large share of a period's coverage (often its home
        # city's event, e.g. the New York Age on the 1913 New York exposition) gets a cap of
        # 3x, so its coverage is read rather than cut.
        by_period = {}
        for (paper, per), g in groups.items():
            by_period[per] = by_period.get(per, 0) + len(g)
        def cap(paper, per, n):
            focus = n >= 2 * args.per_paper_period and n / by_period[per] >= args.focus_share
            return args.per_paper_period * 3 if focus else args.per_paper_period
        chosen = []
        for (paper, per), g in groups.items():
            g.sort(key=lambda sr: (sr[0]["genre"] not in voice, -sr[1]["cluster_size"], -min(sr[1]["n_words"], 1500)))
            c = cap(paper, per, len(g))
            if c > args.per_paper_period:
                print(f"  focus paper: {paper} in {per} ({len(g)} core items, cap {c})")
            chosen += [r for _, r in g[:c]]
        chosen.sort(key=lambda r: (r["date"], r["paper"], r["page"]))
        items = []
        for r in chosen:
            before, after = page_neighbors(work, r, args.neighbor_chars)
            items.append({"id": r["id"], "paper": r["paper"], "date": r["date"], "page": r["page"],
                          "reprinted_in": [p for p in r["cluster_papers"] if p != r["paper"]],
                          "headline": r["headline"], "text": r["text"][:args.max_article],
                          "page_text_before": before, "page_text_after": after})

    bdir = work / f"{args.mode}_batches"
    bdir.mkdir(parents=True, exist_ok=True)
    start = 0
    if args.only_new:
        done = labeled(args.mode)
        for f in bdir.glob("*.jsonl"):  # also skip items already queued in unlabeled batches
            done |= {json.loads(l)["id"] for l in f.open()}
        items = [it for it in items if it["id"] not in done]
        start = max((int(f.stem) + 1 for f in bdir.glob("*.jsonl")), default=0)
    else:
        for old in bdir.glob("*.jsonl"):
            old.unlink()
    n = 0
    for n, i in enumerate(range(0, len(items), size), 1):
        with (bdir / f"{start + n - 1:03d}.jsonl").open("w") as f:
            for it in items[i:i + size]:
                f.write(json.dumps(it, ensure_ascii=False) + "\n")
    print(f"{len(items)} items -> {n} batches in {bdir}" + (f" (starting at {start:03d})" if start else ""))


if __name__ == "__main__":
    main()
