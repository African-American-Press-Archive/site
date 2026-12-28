"""
Article segmenter for one page of OCR JSON.

Copied verbatim from dangerouspress-frontpages/code/01_segment_articles.py
(segment_page and helpers) so topic guides split pages into articles the same way
the front-page topic model does. Works on any page, not just front pages.
"""
import re

import numpy as np

MIN_ARTICLE_CHARS = 100  # skip tiny fragments
COLUMN_WIDTH_ESTIMATE = 250  # pixels per column (adjusts per page)

# Some pages were labeled by an alternate layout-model output that uses
# `article`/`headline` instead of `text`/`paragraph_title`. Normalize so
# the segmenter treats them identically.
LABEL_ALIAS = {"article": "text", "headline": "paragraph_title"}

def estimate_column_width(regions, page_width):
    """Estimate column width from x-coordinates of text regions."""
    x_starts = sorted(set(r["bbox"][0] for r in regions
                          if r["label"] in ("text", "paragraph_title")))
    if len(x_starts) < 2:
        return page_width
    # Find gaps between x-starts
    gaps = [x_starts[i+1] - x_starts[i] for i in range(len(x_starts) - 1)]
    # Large gaps (>100px) are column boundaries
    big_gaps = [g for g in gaps if g > 100]
    if big_gaps:
        return int(np.median(big_gaps))
    return COLUMN_WIDTH_ESTIMATE

def get_column(bbox, col_width):
    """Assign a region to a column based on its x-coordinate."""
    return bbox[0] // max(col_width, 50)

def is_allcaps_headline(text, min_len=15):
    """Check if text starts with an ALL-CAPS line that looks like a headline."""
    lines = text.strip().split("\n")
    first = lines[0].strip() if lines else ""
    if len(first) < min_len:
        return False
    # Must have letters, be mostly uppercase, and have 3+ consecutive caps
    alpha = re.sub(r'[^a-zA-Z]', '', first)
    if len(alpha) < 10:
        return False
    upper_ratio = sum(1 for c in alpha if c.isupper()) / len(alpha)
    return upper_ratio > 0.75 and bool(re.search(r'[A-Z]{3,}', first))

def extract_headline_from_caps(text):
    """Extract the ALL-CAPS headline from the start of a text region."""
    lines = text.strip().split("\n")
    headline_lines = []
    for line in lines:
        line = line.strip()
        if not line:
            continue
        alpha = re.sub(r'[^a-zA-Z]', '', line)
        if len(alpha) >= 5 and sum(1 for c in alpha if c.isupper()) / max(len(alpha), 1) > 0.75:
            headline_lines.append(line)
        else:
            break
    return " ".join(headline_lines) if headline_lines else None

def segment_page(data):
    """Segment a page into articles using multiple signals."""
    regions = [r for r in data.get("regions", []) if r.get("status") == "ok"]
    for r in regions:
        if r.get("label") in LABEL_ALIAS:
            r["label"] = LABEL_ALIAS[r["label"]]
    if not regions:
        return []

    page_w = data.get("width", 2000)
    col_width = estimate_column_width(regions, page_w)

    # Sort regions by column, then y-position
    for r in regions:
        r["_col"] = get_column(r["bbox"], col_width)
        r["_y"] = r["bbox"][1]

    regions.sort(key=lambda r: (r["_col"], r["_y"]))

    # Build articles by detecting boundaries
    articles = []
    current_headline = None
    current_texts = []
    current_col = None

    def flush_article():
        nonlocal current_headline, current_texts
        if current_texts:
            full_text = "\n\n".join(current_texts)
            if len(full_text.strip()) >= MIN_ARTICLE_CHARS:
                articles.append({
                    "headline": current_headline or "",
                    "text": full_text,
                    "n_regions": len(current_texts),
                })
        current_headline = None
        current_texts = []

    prev_y = 0
    prev_col = -1

    for r in regions:
        label = r["label"]
        text = r["text"].strip()
        col = r["_col"]
        y = r["_y"]

        if not text:
            continue

        # ── Signal 1: doc_title = definite article break ────
        if label == "doc_title":
            flush_article()
            current_headline = text
            current_col = col
            prev_y = y
            prev_col = col
            continue

        # ── Signal 2: paragraph_title in a NEW column = article break ──
        if label == "paragraph_title" and col != prev_col:
            flush_article()
            current_headline = text
            current_col = col
            prev_y = y
            prev_col = col
            continue

        # ── Signal 3: paragraph_title in SAME column ────────
        # Could be a subheading or a new article. Heuristic: if the
        # paragraph_title is far from previous text (>150px), treat
        # as new article. Otherwise, treat as subheading.
        if label == "paragraph_title" and col == prev_col:
            gap = y - prev_y if prev_y > 0 else 0
            if gap > 200 or len(current_texts) > 5:
                # Likely a new article
                flush_article()
                current_headline = text
            else:
                # Likely a subheading — include as part of current article
                if not current_headline:
                    current_headline = text
                else:
                    current_texts.append(text)
            current_col = col
            prev_y = y
            prev_col = col
            continue

        # ── Signal 4: text region in a new column = possible break ──
        if label == "text" and col != prev_col:
            # Check if text starts with ALL-CAPS headline
            if is_allcaps_headline(text):
                flush_article()
                headline = extract_headline_from_caps(text)
                current_headline = headline
                # Remove the headline from the text body
                remaining = text[len(headline):].strip() if headline else text
                if remaining:
                    current_texts.append(remaining)
            else:
                # New column but no headline signal — could be continuation
                # or new article. If we have substantial existing content,
                # start fresh.
                if len(current_texts) >= 3:
                    flush_article()
                current_texts.append(text)
            current_col = col
            prev_y = y
            prev_col = col
            continue

        # ── Signal 5: text region, same column ──────────────
        if label == "text":
            # Check for ALL-CAPS headline at start
            if is_allcaps_headline(text) and len(current_texts) >= 1:
                flush_article()
                headline = extract_headline_from_caps(text)
                current_headline = headline
                remaining = text[len(headline):].strip() if headline else text
                if remaining:
                    current_texts.append(remaining)
            else:
                # Check for large vertical gap (>300px) as possible break
                gap = y - prev_y if prev_y > 0 and col == prev_col else 0
                if gap > 400 and len(current_texts) >= 2:
                    flush_article()
                current_texts.append(text)
            prev_y = y
            prev_col = col
            continue

    # Flush last article
    flush_article()

    return articles
