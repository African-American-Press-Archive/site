#!/usr/bin/env python3
"""
ocr-bulk-index.py — Re-index OCR from a list of known OCR JSON files on R2.

Much faster than ocr-index.py when you have a file list, because it skips
the DB query for missing pages and avoids 404s on pages without OCR.

Usage (from workers/ directory):
    python3 scripts/ocr-bulk-index.py /path/to/completed_files.txt [--remote] [--rebuild-fts]
"""

import argparse
import json
import os
import re
import subprocess
import sys
import tempfile
import time
import urllib.request
import urllib.error

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
WORKERS_DIR = os.path.abspath(os.path.join(SCRIPT_DIR, ".."))

DB_NAME = "dangerouspress-db"
BATCH_SIZE = 200
EXCERPT_LEN = 300
FETCH_TIMEOUT = 15
R2_BASE = "https://pages.dangerouspress.org/"
MAX_RETRIES = 5
RETRY_DELAY = 15


def escape_sql(s) -> str:
    if s is None:
        return "NULL"
    return "'" + str(s).replace("'", "''") + "'"


def _wrangler_args(remote: bool) -> list[str]:
    base = ["npx", "wrangler", "d1", "execute", DB_NAME]
    base.append("--remote" if remote else "--local")
    return base


def run_sql(sql: str, remote: bool) -> None:
    result = subprocess.run(
        _wrangler_args(remote) + ["--command", sql],
        cwd=WORKERS_DIR, capture_output=True, text=True,
    )
    if result.returncode != 0:
        print(f"ERROR executing SQL: {result.stderr}", file=sys.stderr)
        sys.exit(1)


def run_sql_batch(statements: list[str], remote: bool) -> None:
    if not statements:
        return
    sql = "\n".join(statements)
    with tempfile.NamedTemporaryFile(mode="w", suffix=".sql", delete=False, encoding="utf-8") as f:
        f.write(sql)
        tmp_path = f.name
    try:
        for attempt in range(1, MAX_RETRIES + 1):
            result = subprocess.run(
                _wrangler_args(remote) + [f"--file={tmp_path}"],
                cwd=WORKERS_DIR, capture_output=True, text=True,
            )
            if result.returncode == 0:
                return
            if ("long-running import" in result.stderr or "Not currently importing" in result.stderr) and attempt < MAX_RETRIES:
                wait = RETRY_DELAY * attempt
                print(f"    D1 busy (attempt {attempt}/{MAX_RETRIES}), waiting {wait}s...")
                time.sleep(wait)
                continue
            print(f"ERROR executing SQL batch: {result.stderr}", file=sys.stderr)
            sys.exit(1)
    finally:
        os.unlink(tmp_path)


def fetch_ocr_text(url: str) -> str | None:
    """Fetch OCR JSON from R2 and extract text. Returns None on failure."""
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "dangerouspress-ocr-indexer/1.0"})
        with urllib.request.urlopen(req, timeout=FETCH_TIMEOUT) as resp:
            data = json.loads(resp.read())
        parts = []
        for region in data.get("regions", []):
            if region.get("status") == "ok":
                text = region.get("text", "").strip()
                if text:
                    parts.append(text)
        return "\n".join(parts) if parts else None
    except Exception as e:
        print(f"    Error fetching {url}: {e}")
        return None


def parse_ocr_key(key: str) -> dict | None:
    """Parse an OCR file key like 'chicago-defender/1919/1919-07-26/page_01.json'
    into issue_id, page_num, and R2 URL."""
    m = re.match(r'^(.+?)/(\d{4})/(\d{4}-\d{2}-\d{2})/page_(\d+)\.json$', key)
    if not m:
        return None
    paper_slug, _year, date, page_str = m.groups()
    page_num = int(page_str)
    issue_id = f"{date}_{paper_slug}"
    return {
        "issue_id": issue_id,
        "page_num": page_num,
        "url": R2_BASE + key,
    }


def run_sql_json(sql: str, remote: bool) -> list[dict]:
    result = subprocess.run(
        _wrangler_args(remote) + ["--command", sql, "--json"],
        cwd=WORKERS_DIR, capture_output=True, text=True,
    )
    if result.returncode != 0:
        print(f"ERROR querying DB: {result.stderr}", file=sys.stderr)
        sys.exit(1)
    data = json.loads(result.stdout)
    return data[0].get("results", [])


def main():
    parser = argparse.ArgumentParser(description="Bulk OCR index from a file list.")
    parser.add_argument("file_list", help="Path to completed files list (one key per line)")
    parser.add_argument("--remote", action="store_true", default=False)
    parser.add_argument("--rebuild-fts", action="store_true", default=False)
    args = parser.parse_args()

    target = "remote" if args.remote else "local"
    print(f"Bulk OCR Indexer — target: {target}")

    # 1. Parse file list
    print(f"Reading file list from {args.file_list} ...")
    with open(args.file_list) as f:
        lines = [line.strip() for line in f if line.strip().endswith(".json") and "page_" in line]

    entries = []
    for line in lines:
        # Strip leading ./ if present
        key = line.lstrip("./")
        parsed = parse_ocr_key(key)
        if parsed:
            entries.append(parsed)

    # 2. Query DB for pages that already have OCR text — skip them
    print("  Querying DB for pages already indexed...")
    rows = run_sql_json(
        "SELECT issue_id || ':' || page_num as key FROM pages WHERE ocr_text IS NOT NULL AND ocr_text != '';",
        args.remote,
    )
    already_indexed = set(r["key"] for r in rows)
    before = len(entries)
    entries = [e for e in entries if f"{e['issue_id']}:{e['page_num']}" not in already_indexed]
    print(f"  {before} total, {before - len(entries)} already indexed, {len(entries)} remaining.")

    print(f"  Found {len(entries)} OCR page files to index.")

    if not entries:
        print("Nothing to do.")
        return

    # 2. Fetch and build SQL updates
    page_updates: list[str] = []
    issue_updates: list[str] = []
    processed = 0
    skipped = 0
    batches_written = 0

    def flush():
        nonlocal page_updates, issue_updates, batches_written
        if not page_updates:
            return
        stmts = page_updates + issue_updates
        batches_written += 1
        print(f"  Writing batch {batches_written} ({len(page_updates)} pages) to D1...")
        run_sql_batch(stmts, args.remote)
        if args.remote:
            time.sleep(2)
        page_updates = []
        issue_updates = []

    for idx, entry in enumerate(entries, start=1):
        if idx % 100 == 0 or idx == 1:
            print(f"  [{idx}/{len(entries)}] Fetching {entry['issue_id']} page {entry['page_num']} ...")

        text = fetch_ocr_text(entry["url"])
        if not text:
            skipped += 1
            continue

        excerpt = text[:EXCERPT_LEN]

        # UPDATE using the unique index (issue_id, page_num) instead of page id
        page_updates.append(
            f"UPDATE pages SET ocr_text = {escape_sql(text)} "
            f"WHERE issue_id = {escape_sql(entry['issue_id'])} AND page_num = {entry['page_num']};"
        )
        # Set excerpt for front pages
        if entry["page_num"] == 1:
            issue_updates.append(
                f"UPDATE issues SET ocr_excerpt = {escape_sql(excerpt)} "
                f"WHERE id = {escape_sql(entry['issue_id'])};"
            )
        processed += 1

        if len(page_updates) >= BATCH_SIZE:
            flush()

    flush()

    print(f"\n  Processed: {processed}, Skipped: {skipped}")

    if args.rebuild_fts:
        print("Rebuilding FTS index...")
        run_sql("INSERT INTO ocr_search(ocr_search) VALUES ('rebuild');", args.remote)
        print("  FTS rebuild complete.")

    print("\nDone.")


if __name__ == "__main__":
    main()
