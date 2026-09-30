#!/usr/bin/env python3
"""
verify.py — Compare search counts in the local v2 build with the live site.

The live site (v1 schema) reports exact counts under 10,000. For each case, the
v2 count is computed with the same FTS expression the v2 Worker builds.
"""
import re
import sqlite3
import time
import urllib.parse
import urllib.request
from pathlib import Path

V2 = Path(__file__).resolve().parents[2] / '.rebuild' / 'v2.sqlite'
MIN_YEAR, MAX_YEAR = 1900, 1930

# (query as typed, FTS query the Worker's sanitizer produces, from, to, papers)
CASES = [
    ('Lelia Mundell', '"Lelia" "Mundell"', None, None, []),
    ('Garvey', '"Garvey"', None, None, []),
    ('Du Bois', '"Du" "Bois"', None, None, []),
    ('Lelia', '"Lelia"', None, None, []),
    ('N.A.A.C.P.', '"n a a c p"', None, None, []),
    ('lynch*', 'lynch*', 1920, 1925, []),
    ('Garvey', '"Garvey"', 1920, 1922, []),
    ('Garvey', '"Garvey"', None, None, ['chicago-defender']),
    ('church', '"church"', 1927, 1927, ['chicago-broad-ax']),
    ('"race riot"', '"race riot"', None, None, []),
]


def years(a, b):
    return ' OR '.join(f'y{y}' for y in range(a, b + 1))


def v2_match(fts, frm, to, papers):
    m = f'ocr_text : ({fts}) AND facets : ({years(frm or MIN_YEAR, to or MAX_YEAR)})'
    if papers:
        m += ' AND facets : (' + ' OR '.join('p' + p.replace('-', '') for p in papers) + ')'
    return m


def live_count(q, frm, to, papers):
    params = [('q', q)] + ([('from', frm)] if frm else []) + ([('to', to)] if to else []) + [('paper', p) for p in papers]
    params.append(('nocache', str(time.time())))
    url = 'https://dangerouspress.org/search?' + urllib.parse.urlencode(params)
    html = urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0'})).read().decode()
    m = re.search(r'search-result-count">([^<]*)', html)
    text = m.group(1)
    if text.startswith('No results'):
        return 0
    n = re.search(r'([\d,]+)', text).group(1)
    return ('>' if text.startswith('More') else '') + n.replace(',', '')


def main():
    con = sqlite3.connect(f'file:{V2}?mode=ro', uri=True)
    ok = True
    for q, fts, frm, to, papers in CASES:
        t = time.time()
        n = con.execute('SELECT COUNT(*) FROM ocr_search WHERE ocr_search MATCH ?', (v2_match(fts, frm, to, papers),)).fetchone()[0]
        ms = (time.time() - t) * 1000
        live = live_count(q, frm, to, papers)
        same = str(n) == str(live) or (str(live).startswith('>') and n > 10000)
        ok &= same
        label = f'{q} {frm or ""}-{to or ""} {",".join(papers)}'.strip()
        print(f'{"ok  " if same else "DIFF"} {label:45} v2={n:<7} live={live:<7} ({ms:.0f} ms local)')
    print('all match' if ok else 'MISMATCHES FOUND')


if __name__ == '__main__':
    main()
