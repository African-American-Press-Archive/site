#!/usr/bin/env python3
"""
ingest.py — CLI tool for ongoing data management of the DangerousPress D1 database.

Usage (from workers/ directory):
    python3 scripts/ingest.py add-paper --slug chicago-defender --title "Chicago Defender" --location "Chicago, Illinois"
    python3 scripts/ingest.py add-issues --paper chicago-defender --source /path/to/jpg-dirs
    python3 scripts/ingest.py add-ocr    --paper chicago-defender [--rebuild-fts]

All subcommands accept --remote to target the remote (production) D1 database.
"""

import argparse
import json
import os
import re
import subprocess
import sys
import tempfile
import time

from d1v2 import day_base, page_id, ocr_text_from_data, set_page_text_sql, mark_duplicate_sql, SLOTS_PER_DAY

# ---------------------------------------------------------------------------
# Config
# ---------------------------------------------------------------------------

SCRIPT_DIR  = os.path.dirname(os.path.abspath(__file__))
WORKERS_DIR = os.path.abspath(os.path.join(SCRIPT_DIR, ".."))
DB_NAME     = "dangerouspress-db-v2"
R2_BASE_URL = "https://pages.dangerouspress.org"

BATCH_SIZE  = 500  # SQL statements per wrangler invocation


# ---------------------------------------------------------------------------
# SQL helpers
# ---------------------------------------------------------------------------

def escape_sql(value):
    """Escape a value for inline SQL (single-quoted string or NULL)."""
    if value is None:
        return "NULL"
    return "'" + str(value).replace("'", "''") + "'"


def _wrangler_d1_args(remote: bool) -> list[str]:
    base = ["npx", "wrangler", "d1"]
    if remote:
        return base + ["execute", DB_NAME, "--remote"]
    return base + ["execute", DB_NAME, "--local"]


def run_sql(sql: str, remote: bool = False) -> None:
    """Execute a single SQL statement via wrangler d1 execute --command."""
    cmd = _wrangler_d1_args(remote) + ["--command", sql]
    result = subprocess.run(cmd, cwd=WORKERS_DIR, capture_output=True, text=True)
    if result.returncode != 0:
        print("ERROR executing SQL:", file=sys.stderr)
        print(result.stderr, file=sys.stderr)
        print("stdout:", result.stdout, file=sys.stderr)
        sys.exit(1)


def run_sql_batch(statements: list[str], remote: bool = False) -> None:
    """Write a batch of SQL statements to a temp file and execute via wrangler."""
    if not statements:
        return
    sql = "\n".join(statements)
    with tempfile.NamedTemporaryFile(
        mode="w", suffix=".sql", delete=False, encoding="utf-8"
    ) as f:
        f.write(sql)
        tmp_path = f.name
    try:
        cmd = _wrangler_d1_args(remote) + [f"--file={tmp_path}"]
        result = subprocess.run(cmd, cwd=WORKERS_DIR, capture_output=True, text=True)
        if result.returncode != 0:
            print("ERROR executing SQL batch:", file=sys.stderr)
            print(result.stderr, file=sys.stderr)
            print("stdout:", result.stdout, file=sys.stderr)
            sys.exit(1)
    finally:
        os.unlink(tmp_path)


def execute_batches(statements: list[str], remote: bool = False) -> None:
    """Split statements into BATCH_SIZE chunks and execute each."""
    for i in range(0, len(statements), BATCH_SIZE):
        batch = statements[i : i + BATCH_SIZE]
        print(f"  Executing batch {i // BATCH_SIZE + 1} ({len(batch)} statements)...")
        run_sql_batch(batch, remote=remote)


def run_sql_json(sql: str, remote: bool = False) -> list[dict]:
    """Execute a SQL query and return rows as a list of dicts."""
    cmd = _wrangler_d1_args(remote) + ["--command", sql, "--json"]
    for attempt in range(3):
        result = subprocess.run(cmd, cwd=WORKERS_DIR, capture_output=True, text=True)
        if result.returncode == 0:
            break
        time.sleep(10 * (attempt + 1))
    else:
        print("ERROR executing SQL query:", file=sys.stderr)
        print(result.stderr, result.stdout[-2000:], file=sys.stderr)
        sys.exit(1)
    try:
        data = json.loads(result.stdout)
        # wrangler --json returns a list; first element has a "results" key
        return data[0].get("results", []) if data else []
    except Exception as e:
        print(f"Warning: could not parse JSON output: {e}", file=sys.stderr)
        return []


# ---------------------------------------------------------------------------
# Subcommand: add-paper
# ---------------------------------------------------------------------------

def cmd_add_paper(args):
    slug     = args.slug
    title    = args.title
    location = args.location or ""

    print(f"Inserting paper: {slug!r} ({title!r}) ...")
    # Upsert, not INSERT OR REPLACE: REPLACE deletes the row, wiping description, credits and stats
    sql = (
        f"INSERT INTO papers (slug, title, location) "
        f"VALUES ({escape_sql(slug)}, {escape_sql(title)}, {escape_sql(location)}) "
        f"ON CONFLICT(slug) DO UPDATE SET title = excluded.title, location = excluded.location;"
    )
    run_sql(sql, remote=args.remote)
    print("Done.")


# ---------------------------------------------------------------------------
# Subcommand: add-issues
# ---------------------------------------------------------------------------

def _parse_date_from_dirname(dirname: str):
    """
    Try to extract a YYYY-MM-DD date from a directory name.
    Accepts: 1920-03-15, 19200315, 1920_03_15, etc.
    Returns (date_str, year, month) or (None, None, None).
    """
    m = re.search(r"(\d{4})[-_]?(\d{2})[-_]?(\d{2})", dirname)
    if m:
        y, mo, d = m.group(1), m.group(2), m.group(3)
        return f"{y}-{mo}-{d}", int(y), int(mo)
    return None, None, None


def _make_issue_id(paper_slug: str, date_str: str) -> str:
    return f"{date_str}_{paper_slug}"


def cmd_add_issues(args):
    paper_slug = args.paper
    source_dir = os.path.abspath(args.source)

    if not os.path.isdir(source_dir):
        print(f"ERROR: source directory not found: {source_dir}", file=sys.stderr)
        sys.exit(1)

    # Verify the paper exists
    rows = run_sql_json(
        f"SELECT slug FROM papers WHERE slug = {escape_sql(paper_slug)};",
        remote=args.remote,
    )
    if not rows:
        print(
            f"ERROR: paper {paper_slug!r} not found in database. "
            "Run add-paper first.",
            file=sys.stderr,
        )
        sys.exit(1)

    # Each sub-directory of source_dir is one issue (named by date)
    issue_dirs = sorted(
        d for d in os.listdir(source_dir)
        if os.path.isdir(os.path.join(source_dir, d))
    )

    issue_statements = []
    page_statements  = []
    parsed_issues    = []  # (date_str, year, month, page_paths)

    for dirname in issue_dirs:
        date_str, year, month = _parse_date_from_dirname(dirname)
        if not date_str:
            print(f"  Skipping {dirname!r}: cannot parse date")
            continue

        issue_dir = os.path.join(source_dir, dirname)
        # Pages only: thumb.jpg sits in the same directory but is not a page
        jpg_files = sorted(
            f for f in os.listdir(issue_dir)
            if f.lower().endswith(".jpg") and f.lower() != "thumb.jpg"
        )

        if not jpg_files:
            print(f"  Skipping {dirname!r}: no .jpg files found")
            continue

        # Build full R2 URLs: https://pages.dangerouspress.org/paper_slug/year/date/filename.jpg
        r2_prefix = f"{R2_BASE_URL}/{paper_slug}/{year}/{date_str}"
        page_paths = [f"{r2_prefix}/{jpg}" for jpg in jpg_files]
        issue_thumb = f"{r2_prefix}/thumb.jpg"

        parsed_issues.append((date_str, year, month, page_paths, issue_thumb))

    if not parsed_issues:
        print("No issues found to insert.")
        return

    # Sort by date ascending for seq numbering
    parsed_issues.sort(key=lambda x: x[0])

    # Page ids are date-ordered (see d1v2.py): find the next free slot on each date.
    # Existing pages keep their ids; ON CONFLICT below only refreshes their image URL.
    # One query for every date in the batch (a query per date is slow and fails on long runs).
    dates = sorted({d for d, *_ in parsed_issues})
    lo, hi = day_base(dates[0]), day_base(dates[-1]) + SLOTS_PER_DAY
    rows = run_sql_json(
        f"SELECT id / {SLOTS_PER_DAY} AS day, MAX(id) AS m FROM pages "
        f"WHERE id >= {lo} AND id < {hi} GROUP BY day;",
        remote=args.remote,
    )
    max_by_day = {r["day"]: r["m"] for r in rows}
    next_slot = {}
    for date_str in dates:
        base = day_base(date_str)
        m = max_by_day.get(base // SLOTS_PER_DAY)
        next_slot[date_str] = 0 if m is None else m - base + 1

    for seq, (date_str, year, month, page_paths, issue_thumb) in enumerate(parsed_issues, start=1):
        issue_id   = _make_issue_id(paper_slug, date_str)
        page_count = len(page_paths)

        # Upsert, not INSERT OR REPLACE: REPLACE deletes the row, wiping ocr_excerpt/source_url
        issue_statements.append(
            f"INSERT INTO issues "
            f"(id, paper_slug, date, year, month, seq, page_count, thumbnail_url) "
            f"VALUES ("
            f"{escape_sql(issue_id)}, {escape_sql(paper_slug)}, {escape_sql(date_str)}, "
            f"{year}, {month}, {seq}, {page_count}, {escape_sql(issue_thumb)}) "
            f"ON CONFLICT(id) DO UPDATE SET paper_slug = excluded.paper_slug, date = excluded.date, "
            f"year = excluded.year, month = excluded.month, seq = excluded.seq, "
            f"page_count = excluded.page_count, thumbnail_url = excluded.thumbnail_url;"
        )

        for page_num, image_url in enumerate(page_paths, start=1):
            pid = page_id(date_str, next_slot[date_str])
            next_slot[date_str] += 1
            page_statements.append(
                f"INSERT INTO pages (id, issue_id, paper_slug, year, page_num, image_url) "
                f"VALUES ({pid}, {escape_sql(issue_id)}, {escape_sql(paper_slug)}, {year}, {page_num}, {escape_sql(image_url)}) "
                f"ON CONFLICT(issue_id, page_num) DO UPDATE SET image_url = excluded.image_url;"
            )

    print(f"Inserting {len(issue_statements)} issues ...")
    execute_batches(issue_statements, remote=args.remote)

    print(f"Inserting {len(page_statements)} pages ...")
    execute_batches(page_statements, remote=args.remote)

    # Update paper stats — derive from all issues in DB, not just this batch
    update_sql = (
        f"UPDATE papers SET "
        f"issue_count = (SELECT COUNT(*) FROM issues WHERE paper_slug = {escape_sql(paper_slug)}), "
        f"first_date = (SELECT MIN(date) FROM issues WHERE paper_slug = {escape_sql(paper_slug)}), "
        f"last_date = (SELECT MAX(date) FROM issues WHERE paper_slug = {escape_sql(paper_slug)}), "
        f"thumbnail_url = (SELECT thumbnail_url FROM issues WHERE paper_slug = {escape_sql(paper_slug)} ORDER BY date ASC LIMIT 1) "
        f"WHERE slug = {escape_sql(paper_slug)};"
    )
    run_sql(update_sql, remote=args.remote)
    print(f"Updated paper stats for {paper_slug!r}.")
    print("Done.")


# ---------------------------------------------------------------------------
# Subcommand: add-ocr
# ---------------------------------------------------------------------------

def _fetch_r2_json(r2_path: str) -> dict | None:
    """
    Fetch a JSON file from R2 via HTTP.
    r2_path should be the key (e.g. 'chicago-defender/1920/1920-03-15/page_01.json').
    """
    url = f"{R2_BASE_URL}/{r2_path}"
    try:
        import urllib.request
        # pages.dangerouspress.org rejects Python's default user agent (403)
        req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (dangerouspress ingest)"})
        with urllib.request.urlopen(req, timeout=15) as resp:
            if resp.status == 200:
                return json.loads(resp.read().decode("utf-8"))
    except Exception:
        pass
    return None


def cmd_add_ocr(args):
    paper_slug  = args.paper
    rebuild_fts = args.rebuild_fts

    # Get all pages for this paper
    rows = run_sql_json(
        f"SELECT p.id, p.issue_id, p.page_num, p.image_url, p.year "
        f"FROM pages p "
        f"WHERE p.paper_slug = {escape_sql(paper_slug)} "
        f"ORDER BY p.id;",
        remote=args.remote,
    )

    if not rows:
        print(f"No pages found for paper {paper_slug!r}.", file=sys.stderr)
        sys.exit(1)

    print(f"Found {len(rows)} pages for {paper_slug!r}. Fetching OCR JSON from R2 ...")

    statements     = []
    duplicates     = 0
    issue_excerpts = {}  # issue_id -> first non-empty text chunk

    for i, row in enumerate(rows, start=1):
        pid       = row["id"]
        issue_id  = row["issue_id"]
        page_num  = row["page_num"]
        image_url = row["image_url"]

        # Derive R2 JSON path from image_url (replace .jpg with .json)
        if image_url.startswith("http"):
            # Full URL — extract the path component
            r2_path = re.sub(r"^https?://[^/]+/", "", image_url)
        else:
            r2_path = image_url
        r2_json_path = re.sub(r"\.jpg$", ".json", r2_path, flags=re.IGNORECASE)

        if i % 20 == 0 or i == len(rows):
            print(f"  [{i}/{len(rows)}] {r2_json_path}")

        data = _fetch_r2_json(r2_json_path)
        if data and data.get("is_duplicate") is True:
            statements += mark_duplicate_sql(pid)
            duplicates += 1
            continue
        ocr_text = ocr_text_from_data(data)
        if ocr_text:
            statements += set_page_text_sql(pid, paper_slug, row["year"], ocr_text)

        # First page of each issue becomes the excerpt
        if ocr_text and issue_id not in issue_excerpts:
            # Take up to 500 characters for the excerpt
            issue_excerpts[issue_id] = ocr_text[:500].strip()

    # Index text in ocr_search (text itself stays in R2)
    print(f"\nIndexing OCR text ({len(statements)} statements, {duplicates} duplicates flagged) ...")
    execute_batches(statements, remote=args.remote)

    # Update issue ocr_excerpt
    print(f"Updating OCR excerpts for {len(issue_excerpts)} issues ...")
    excerpt_stmts = [
        f"UPDATE issues SET ocr_excerpt = {escape_sql(excerpt)} "
        f"WHERE id = {escape_sql(iid)};"
        for iid, excerpt in issue_excerpts.items()
    ]
    execute_batches(excerpt_stmts, remote=args.remote)

    # Optionally merge FTS segments (contentless tables can't 'rebuild')
    if rebuild_fts:
        print("Optimizing FTS index ...")
        run_sql("INSERT INTO ocr_search(ocr_search) VALUES('optimize');", remote=args.remote)
        print("FTS index optimized.")

    print("Done.")


# ---------------------------------------------------------------------------
# CLI entry point
# ---------------------------------------------------------------------------

def main():
    parser = argparse.ArgumentParser(
        description="DangerousPress ingest CLI — manage papers, issues, pages, and OCR.",
    )
    parser.add_argument(
        "--remote",
        action="store_true",
        default=False,
        help="Target the remote (production) D1 database instead of local.",
    )

    sub = parser.add_subparsers(dest="command", required=True)

    # add-paper
    p_paper = sub.add_parser("add-paper", help="Insert a new paper into the database.")
    p_paper.add_argument("--slug",     required=True, help="URL-safe slug, e.g. chicago-defender")
    p_paper.add_argument("--title",    required=True, help="Display title, e.g. 'Chicago Defender'")
    p_paper.add_argument("--location", default="",    help="City, State")

    # add-issues
    p_issues = sub.add_parser(
        "add-issues",
        help="Read JPG directories, insert issues + pages, update paper stats.",
    )
    p_issues.add_argument("--paper",  required=True, help="Paper slug (must already exist)")
    p_issues.add_argument(
        "--source", required=True,
        help="Directory containing one sub-directory per issue (named by date).",
    )

    # add-ocr
    p_ocr = sub.add_parser(
        "add-ocr",
        help="Fetch OCR JSONs from R2, update pages.ocr_text, set issues.ocr_excerpt.",
    )
    p_ocr.add_argument("--paper",       required=True, help="Paper slug")
    p_ocr.add_argument("--rebuild-fts", action="store_true", default=False,
                       help="Trigger an FTS index rebuild after updating OCR text.")

    args = parser.parse_args()

    if args.command == "add-paper":
        cmd_add_paper(args)
    elif args.command == "add-issues":
        cmd_add_issues(args)
    elif args.command == "add-ocr":
        cmd_add_ocr(args)
    else:
        parser.print_help()
        sys.exit(1)


if __name__ == "__main__":
    main()
