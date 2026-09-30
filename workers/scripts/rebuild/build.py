#!/usr/bin/env python3
"""
build.py — Build the v2 database from the local export (see docs/rebuild-plan.md).

Reads .rebuild/old.sqlite (from export.py) and writes:
  .rebuild/v2.sqlite     local v2 database, for verification
  .rebuild/sql/NNNN.sql  import chunks for the new D1 database, in order

Usage: python3 scripts/rebuild/build.py [--chunk-mb 50]
"""
import argparse
import datetime as dt
import sqlite3
from collections import defaultdict
from pathlib import Path

WORKERS_DIR = Path(__file__).resolve().parents[2]
REBUILD = WORKERS_DIR / '.rebuild'
SCHEMA = WORKERS_DIR / 'src' / 'db' / 'schema-v2.sql'
EPOCH = dt.date(1800, 1, 1)
SLOTS_PER_DAY = 4096


def page_id(date: str, slot: int) -> int:
    """Date-ordered page id. Keep in sync with pageId() in the Worker and ingest scripts."""
    assert 0 <= slot < SLOTS_PER_DAY, f'slot {slot} out of range for {date}'
    return (dt.date.fromisoformat(date) - EPOCH).days * SLOTS_PER_DAY + slot


def facets(slug: str, year: int) -> str:
    return f'p{slug.replace("-", "")} y{year}'


def schema_statements(schema: str) -> list[str]:
    """Schema as one-line statements. Comments are stripped first: they may contain ';'."""
    code = '\n'.join(l for l in schema.splitlines() if not l.strip().startswith('--'))
    return [' '.join(st.split()) + ';' for st in code.split(';') if st.strip()]


def sql_lit(v) -> str:
    if v is None:
        return 'NULL'
    if isinstance(v, (int, float)):
        return str(v)
    return "'" + str(v).replace("'", "''") + "'"


class ChunkWriter:
    """Splits SQL statements across files of roughly chunk_bytes each."""

    def __init__(self, out_dir: Path, chunk_bytes: int):
        out_dir.mkdir(parents=True, exist_ok=True)
        for old in out_dir.glob('*.sql'):
            old.unlink()
        self.dir, self.limit, self.n, self.size, self.f = out_dir, chunk_bytes, 0, 0, None
        self.max_stmt = 0

    def write(self, stmt: str):
        data = stmt + '\n'
        self.max_stmt = max(self.max_stmt, len(data.encode()))
        if self.f is None or self.size + len(data) > self.limit:
            if self.f:
                self.f.close()
            self.n += 1
            self.f = open(self.dir / f'{self.n:04d}.sql', 'w')
            self.size = 0
        self.f.write(data)
        self.size += len(data)

    def close(self):
        if self.f:
            self.f.close()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--chunk-mb', type=int, default=50)
    args = ap.parse_args()

    old = sqlite3.connect(REBUILD / 'old.sqlite')
    v2_path = REBUILD / 'v2.sqlite'
    v2_path.unlink(missing_ok=True)
    v2 = sqlite3.connect(v2_path)
    schema = SCHEMA.read_text()
    v2.executescript(schema)
    out = ChunkWriter(REBUILD / 'sql', args.chunk_mb * 1024 * 1024)
    for stmt in schema_statements(schema):
        out.write(stmt)

    # Facet tokens must be unique per paper
    slugs = [r[0] for r in old.execute('SELECT slug FROM papers')]
    tokens = defaultdict(list)
    for s in slugs:
        tokens[s.replace('-', '')].append(s)
    clashes = {t: s for t, s in tokens.items() if len(s) > 1}
    assert not clashes, f'facet token collisions: {clashes}'

    for table in ('papers', 'issues'):
        cur = old.execute(f'SELECT * FROM {table}')
        cols = [d[0] for d in cur.description]
        rows = cur.fetchall()
        v2.executemany(f'INSERT INTO {table} ({",".join(cols)}) VALUES ({",".join("?" * len(cols))})', rows)
        for r in rows:
            out.write(f'INSERT INTO {table} ({",".join(cols)}) VALUES ({",".join(sql_lit(v) for v in r)});')
        print(f'{table}: {len(rows)}')

    # Pages in publication order; slot = position within that date
    # Sort metadata only, then look text up by id, so the sorter never carries 4.6 GB of text
    order = old.execute('''
      SELECT pg.id, pg.issue_id, i.paper_slug, i.year, i.date, pg.page_num, pg.image_url, pg.thumbnail_url,
             pg.is_duplicate
      FROM pages pg JOIN issues i ON i.id = pg.issue_id
      ORDER BY i.date, i.paper_slug, pg.issue_id, pg.page_num''').fetchall()
    total_pages = old.execute('SELECT COUNT(*) FROM pages').fetchone()[0]
    assert len(order) == total_pages, f'{total_pages - len(order)} pages have no matching issue'
    slot_date, slot = None, 0
    n = indexed = dups = empty = 0
    for old_id, issue_id, slug, year, date, page_num, image_url, thumb, is_dup in order:
        text = old.execute('SELECT ocr_text FROM pages WHERE id = ?', (old_id,)).fetchone()[0]
        if date != slot_date:
            slot_date, slot = date, 0
        pid = page_id(date, slot)
        slot += 1
        has_text = 1 if (text and not is_dup) else 0
        row = (pid, issue_id, slug, year, page_num, image_url, thumb, has_text, is_dup or 0)
        v2.execute('INSERT INTO pages VALUES (?,?,?,?,?,?,?,?,?)', row)
        out.write(f'INSERT INTO pages VALUES ({",".join(sql_lit(v) for v in row)});')
        if has_text:
            f = facets(slug, year)
            v2.execute('INSERT INTO ocr_search(rowid, ocr_text, facets) VALUES (?,?,?)', (pid, text, f))
            out.write(f'INSERT INTO ocr_search(rowid, ocr_text, facets) VALUES ({pid},{sql_lit(text)},{sql_lit(f)});')
            indexed += 1
        elif is_dup:
            dups += 1
        else:
            empty += 1
        n += 1
        if n % 20000 == 0:
            v2.commit()
            print(f'  pages {n}', flush=True)
    v2.commit()
    out.close()

    v2.execute("INSERT INTO ocr_search(ocr_search) VALUES ('optimize')")
    v2.commit()
    print(f'pages: {n} (indexed {indexed}, duplicates {dups}, no text {empty})')
    print(f'sql chunks: {out.n}, largest statement: {out.max_stmt:,} bytes')
    print(f'v2.sqlite: {v2_path.stat().st_size / 1e9:.2f} GB')


if __name__ == '__main__':
    main()
