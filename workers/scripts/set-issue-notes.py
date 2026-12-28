#!/usr/bin/env python3
"""
Load issue condition data into D1: reader-facing notes and page structure.

This script owns the issue_notes table, issues.missing_pages and pages.printed_page.
It clears all three and reloads them from two CSVs, so the CSVs are the source of truth:

data/issue-notes.csv   paper_slug, date, kind, note
    kind is misdated | missing_pages | damaged | other. Notes render on the issue page
    under "About this issue". Don't add a note that only says which pages are missing:
    that line is generated from issue-pages.csv.

data/issue-pages.csv   paper_slug, date, missing_pages, printed_pages[, basis]
    missing_pages: printed pages not in the scans, e.g. "1" or "5,6", with "?" for each
    missing page whose number isn't known, e.g. "1,?" = the front page and one other (may be empty).
    printed_pages: the printed number of every scan in scan order, with ranges and "?"
    for unknown, e.g. "2-8" for seven scans that start on page 2 (may be empty).
    basis (optional, not loaded): how printed_pages was established, "read" from the running
    heads or "inferred" (page 1 missing and the count matches the paper's usual length).

Duplicate scans are not recorded here; mark them with pages.is_duplicate, which hides them.
Dates are the dates issues are filed under.

Usage:
    cd workers
    python3 scripts/set-issue-notes.py --remote --dry-run
    python3 scripts/set-issue-notes.py --remote
"""

import argparse
import csv
import json
import os
import re
import subprocess
import sys
import tempfile

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
WORKERS_DIR = os.path.abspath(os.path.join(SCRIPT_DIR, ".."))
NOTES_CSV = os.path.join(WORKERS_DIR, "data", "issue-notes.csv")
PAGES_CSV = os.path.join(WORKERS_DIR, "data", "issue-pages.csv")
DB_NAME = "dangerouspress-db-v2"
KINDS = {"misdated", "missing_pages", "damaged", "other"}


def escape_sql(s):
    return "'" + s.replace("'", "''") + "'"


def issue_key(row, n, errors):
    slug, date = row.get("paper_slug", "").strip(), row.get("date", "").strip()
    if not re.fullmatch(r"[a-z0-9-]+", slug):
        errors.append(f"{n}: bad paper_slug {slug!r}")
    elif not re.fullmatch(r"\d{4}-\d{2}-\d{2}", date):
        errors.append(f"{n}: bad date {date!r}")
    else:
        return slug, date
    return None


def read_csv(path):
    with open(path, newline="", encoding="utf-8") as f:
        yield from ((f"{os.path.basename(path)} line {n}", row) for n, row in enumerate(csv.DictReader(f), 2))


def read_notes(errors):
    notes = []
    for where, row in read_csv(NOTES_CSV):
        key = issue_key(row, where, errors)
        kind, note = row.get("kind", "").strip(), row.get("note", "").strip()
        if key and kind not in KINDS:
            errors.append(f"{where}: kind must be one of {sorted(KINDS)}, got {kind!r}")
        elif key and not note:
            errors.append(f"{where}: empty note")
        elif key:
            notes.append((*key, kind, note))
    return notes


def expand(spec):
    """'2-4,?,6' -> [2, 3, 4, None, 6]; raises ValueError on bad input."""
    out = []
    for part in filter(None, (p.strip() for p in spec.split(","))):
        if part == "?":
            out.append(None)
        elif m := re.fullmatch(r"(\d+)-(\d+)", part):
            a, b = int(m[1]), int(m[2])
            if b < a:
                raise ValueError(part)
            out.extend(range(a, b + 1))
        elif part.isdigit():
            out.append(int(part))
        else:
            raise ValueError(part)
    return out


def read_pages(errors):
    rows = []
    for where, row in read_csv(PAGES_CSV):
        key = issue_key(row, where, errors)
        try:
            missing = expand(row.get("missing_pages", ""))
            printed = expand(row.get("printed_pages", ""))
        except ValueError as e:
            errors.append(f"{where}: can't read page list part {e}")
            continue
        if set(m for m in missing if m) & set(p for p in printed if p):
            errors.append(f"{where}: a page is both missing and printed")
        elif key and not (missing or printed):
            errors.append(f"{where}: give missing_pages or printed_pages")
        elif key:
            rows.append((*key, missing, printed))
    return rows


def wrangler(location, args):
    result = subprocess.run(["npx", "wrangler", "d1", "execute", DB_NAME, location, *args],
                            cwd=WORKERS_DIR, capture_output=True, text=True)
    if result.returncode != 0:
        sys.exit(f"  SQL error: {result.stderr[:300]}")
    return result.stdout


def scan_counts(keys, location):
    """(paper_slug, date) -> number of scans, or None when there's no such issue."""
    values = ", ".join(f"({escape_sql(s)}, {escape_sql(d)})" for s, d in sorted(keys))
    sql = (f"WITH k(paper_slug, date) AS (VALUES {values}) "
           "SELECT k.paper_slug, k.date, i.id, (SELECT COUNT(*) FROM pages p WHERE p.issue_id = i.id) AS n "
           "FROM k LEFT JOIN issues i ON i.paper_slug = k.paper_slug AND i.date = k.date")
    out = json.loads(wrangler(location, ["--json", "--command", sql]))
    return {(r["paper_slug"], r["date"]): (r["n"] if r["id"] else None) for r in out[0]["results"]}


def build_statements(notes, pages):
    stmts = ["DELETE FROM issue_notes;",
             "UPDATE issues SET missing_pages = NULL WHERE missing_pages IS NOT NULL;",
             "UPDATE pages SET printed_page = NULL WHERE printed_page IS NOT NULL;"]
    stmts += [f"INSERT INTO issue_notes (paper_slug, date, kind, note) VALUES "
              f"({escape_sql(s)}, {escape_sql(d)}, {escape_sql(k)}, {escape_sql(n)});" for s, d, k, n in notes]
    for slug, date, missing, printed in pages:
        where = f"paper_slug = {escape_sql(slug)} AND date = {escape_sql(date)}"
        if missing:
            stmts.append(f"UPDATE issues SET missing_pages = {escape_sql(','.join('?' if m is None else str(m) for m in missing))} WHERE {where};")
        for scan, num in enumerate(printed, 1):
            if num is not None:
                stmts.append(f"UPDATE pages SET printed_page = {num} WHERE page_num = {scan} "
                             f"AND issue_id = (SELECT id FROM issues WHERE {where});")
    return stmts


def main():
    parser = argparse.ArgumentParser(description="Load issue notes and page structure into D1")
    parser.add_argument("--remote", action="store_true")
    parser.add_argument("--local", action="store_true")
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()
    if args.remote == args.local:
        sys.exit("Specify --remote or --local")
    location = "--remote" if args.remote else "--local"

    errors = []
    notes, pages = read_notes(errors), read_pages(errors)
    if errors:
        sys.exit("\n".join(errors))

    # Typos in a date leave a note with no issue; a wrong printed_pages length would
    # mislabel scans, so that one is an error
    counts = scan_counts({(s, d) for s, d, *_ in notes + pages}, location) if notes or pages else {}
    for key, n in sorted(counts.items()):
        if n is None:
            print(f"  warning: no issue {key[0]} {key[1]}; its notes will not show", file=sys.stderr)
    for slug, date, _, printed in pages:
        n = counts.get((slug, date))
        if printed and n is not None and len(printed) != n:
            errors.append(f"{slug} {date}: printed_pages lists {len(printed)} scans but the issue has {n}")
    if errors:
        sys.exit("\n".join(errors))

    stmts = build_statements(notes, pages)
    if args.dry_run:
        print("\n".join(stmts))
        return
    print(f"Loading {len(notes)} notes and {len(pages)} page records...")
    with tempfile.NamedTemporaryFile(mode="w", suffix=".sql", delete=False, encoding="utf-8") as f:
        f.write("\n".join(stmts))
        tmp = f.name
    try:
        wrangler(location, [f"--file={tmp}"])
        print("  OK")
    finally:
        os.unlink(tmp)


if __name__ == "__main__":
    main()
