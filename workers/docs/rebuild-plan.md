# D1 rebuild: OCR text out of D1, date-ordered ids, filters in FTS

Status (2026-09-30): Phases 1–4 done. `dangerouspress-db-v2` (id `bb1b901f-a5a7-4b44-8a67-8be0177e23ad`) is imported
and verified against the local build (1.99 GB). Waiting on cutover approval. The old DB `dangerouspress-db` is untouched.

Cutover done 2026-09-30. Since then: year filters are rowid ranges (2x faster ranking), unquoted
stopwords are dropped, excerpt CPU cut ~3x, page text is edge-cached, Smart Placement is on.
Remaining slow case: ranking a single very common word scores every match (`the` alone ~2.1 s SQL,
`church`/`Negro` ~0.5 s). Repeat searches come from the edge cache.

## Why

- `dangerouspress-db` is 8.3 GB of a 10 GB D1 cap: `pages.ocr_text` ≈ 4.6 GB, FTS index ≈ 3.3 GB.
- Text inline in `pages` makes every search join and any `pages` scan slow (a `COUNT(*) WHERE ocr_text IS NULL` takes ~22 s), and D1 runs one query at a time, so those scans stall everyone.
- Date sorts and paper/year filters have to join every FTS match before they can sort or filter.

## Verified assumptions (2026-09-30)

- R2 OCR JSON (`{image path}.json`, regions with `status == 'ok'`, joined by `\n`) reproduces D1 `ocr_text` exactly on a 5-page sample. So R2 JSON is the text source of truth; no new text files are needed.
- D1 supports contentless FTS5 with `contentless_delete=1`, porter stemming, column filters (`facets:(y1925 OR y1910)`), and `ORDER BY rowid DESC`.
- Public `pages.dangerouspress.org` blocks non-browser user agents (Python default UA → 403). The Worker reads R2 through the binding.

## New schema (`dangerouspress-db-v2`)

- `papers`, `issues`: unchanged (`issues.ocr_excerpt` kept).
- `pages`: no `ocr_text`. Adds denormalized `paper_slug`, `year`, and `has_text`. Index on `image_url` (the OCR webhook currently full-scans per key).
- **Date-ordered ids**: `id = days_since(1900-01-01, issue date) * 4096 + slot`. Slot is assigned at ingest (the next free one that day). About 1,200 pages per day at most today, so 4,096 gives headroom. The rowid order is then date order forever, including for pages ingested later.
- `ocr_search`: `fts5(ocr_text, facets, content='', contentless_delete=1, tokenize='porter unicode61')`. `facets` holds `p{slug without dashes} y{year}`. Duplicate pages are never inserted. No triggers: ingest writes FTS rows explicitly.

## What changes in the Worker

- Search: count, filter and sort run in the FTS index alone (`MATCH 'q AND facets:(...)'`, `ORDER BY rank` or `rowid`). Only the 20 results are joined to `pages`/`issues`.
- Snippets: FTS can't make them without content. The Worker fetches the 20 result JSONs from R2, extracts text, and highlights terms with a porter stemmer (JS port matching SQLite's porter).
- Issue page SEO text: built from the issue's R2 JSONs.
- `/admin` OCR webhook and `/admin/ocr-status`: write/read FTS + `has_text` instead of `ocr_text`.
- Ingest scripts (`ingest.py`, `ocr-index.py`, `ocr-bulk-index.py`, `ocr-from-list.py`): same change.

## Phases

1. **Export** old DB to local SQLite by id-range pages (`scripts/rebuild/export.py` → `workers/.rebuild/old.sqlite`). Read-only, short queries.
2. **Build** v2 locally: new ids, pages metadata, FTS. Check that search counts match the old DB on a query set, and check the maximum text length against D1's 100 KB statement limit.
3. **Worker code** for v2 behind a `DB` binding switch; test with `wrangler dev` against v2.
4. **Import** into a new D1 database `dangerouspress-db-v2` (chunked SQL files).
5. **Cutover**: point the `DB` binding at v2 and deploy. Rollback = redeploy the previous version (old DB still there).
6. **Cleanup** after a soak period: update ingest scripts, delete the old DB.
