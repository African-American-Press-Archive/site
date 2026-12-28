#!/usr/bin/env python3
"""
export.py — Copy the live D1 database into a local SQLite file, read-only.

Pages are pulled in short id-range batches so no single query holds D1 for
long. Resumable: re-running continues after the highest id already exported.

Usage: python3 scripts/rebuild/export.py [--out .rebuild/old.sqlite] [--batch 200] [--workers 4]
"""
import argparse
import json
import sqlite3
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

DB_NAME = 'dangerouspress-db'
WORKERS_DIR = Path(__file__).resolve().parents[2]


def d1(sql: str) -> list[dict]:
    """Run one read query against remote D1 via wrangler and return rows."""
    for attempt in range(4):
        proc = subprocess.run(
            ['npx', 'wrangler', 'd1', 'execute', DB_NAME, '--remote', '--json', '--command', sql],
            cwd=WORKERS_DIR, capture_output=True, text=True,
        )
        try:
            return json.loads(proc.stdout)[0]['results']
        except (json.JSONDecodeError, KeyError, IndexError):
            print(f'  retry {attempt + 1}: {proc.stdout[-300:]}{proc.stderr[-300:]}', file=sys.stderr)
    raise RuntimeError(f'query failed: {sql[:120]}')


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--out', default=str(WORKERS_DIR / '.rebuild' / 'old.sqlite'))
    ap.add_argument('--batch', type=int, default=200)
    ap.add_argument('--workers', type=int, default=4)
    args = ap.parse_args()

    Path(args.out).parent.mkdir(parents=True, exist_ok=True)
    con = sqlite3.connect(args.out)
    con.executescript('''
      CREATE TABLE IF NOT EXISTS papers (slug TEXT PRIMARY KEY, title TEXT, location TEXT, issue_count INTEGER,
        first_date TEXT, last_date TEXT, thumbnail_url TEXT, description TEXT, description_source TEXT, image_source TEXT);
      CREATE TABLE IF NOT EXISTS issues (id TEXT PRIMARY KEY, paper_slug TEXT, date TEXT, year INTEGER, month INTEGER,
        seq INTEGER, page_count INTEGER, thumbnail_url TEXT, ocr_excerpt TEXT);
      CREATE TABLE IF NOT EXISTS pages (id INTEGER PRIMARY KEY, issue_id TEXT, page_num INTEGER, image_url TEXT,
        thumbnail_url TEXT, ocr_text TEXT, is_duplicate INTEGER);
    ''')

    # Small tables: whole copy each run
    for table, key in (('papers', 'slug'), ('issues', 'id')):
        rows, last = [], ''
        while True:
            batch = d1(f"SELECT * FROM {table} WHERE {key} > '{last}' ORDER BY {key} LIMIT 5000")
            if not batch:
                break
            rows += batch
            last = batch[-1][key].replace("'", "''")
        cols = list(rows[0].keys())
        con.executemany(f'INSERT OR REPLACE INTO {table} ({",".join(cols)}) VALUES ({",".join("?" * len(cols))})',
                        [tuple(r[c] for c in cols) for r in rows])
        con.commit()
        print(f'{table}: {len(rows)} rows')

    # Pages: plan id ranges from the (cheap, index-only) id list, then fetch text in parallel
    start = con.execute('SELECT COALESCE(MAX(id), 0) FROM pages').fetchone()[0]
    ids, last = [], start
    while True:
        batch = [r['id'] for r in d1(f'SELECT id FROM pages WHERE id > {last} ORDER BY id LIMIT 50000')]
        if not batch:
            break
        ids += batch
        last = batch[-1]
    ranges = [(ids[i], ids[min(i + args.batch, len(ids)) - 1]) for i in range(0, len(ids), args.batch)]
    print(f'pages: {len(ids)} to export after id {start}, {len(ranges)} batches')

    cols = ['id', 'issue_id', 'page_num', 'image_url', 'thumbnail_url', 'ocr_text', 'is_duplicate']

    def fetch(rng):
        lo, hi = rng
        return d1(f'SELECT {",".join(cols)} FROM pages WHERE id BETWEEN {lo} AND {hi}')

    # Insert in range order so MAX(id) is a safe resume point
    done = 0
    with ThreadPoolExecutor(args.workers) as pool:
        for rows in pool.map(fetch, ranges):
            con.executemany(f'INSERT OR REPLACE INTO pages VALUES ({",".join("?" * len(cols))})',
                            [tuple(r[c] for c in cols) for r in rows])
            con.commit()
            done += len(rows)
            if done % 10000 < args.batch:
                print(f'  {done}/{len(ids)}', flush=True)
    print('pages done:', con.execute('SELECT COUNT(*) FROM pages').fetchone()[0])


if __name__ == '__main__':
    main()
