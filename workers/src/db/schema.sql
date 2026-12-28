-- Schema v2 (dangerouspress-db-v2): OCR text lives in R2 (the per-page .json files), not in D1.
-- See docs/rebuild-plan.md. The v1 schema (dangerouspress-db) is kept in schema-v1.sql.

-- Papers table
CREATE TABLE IF NOT EXISTS papers (
  slug TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  location TEXT,
  issue_count INTEGER DEFAULT 0,
  first_date TEXT,
  last_date TEXT,
  thumbnail_url TEXT,
  description TEXT,
  description_source TEXT,
  image_source TEXT
);

-- Issues table
CREATE TABLE IF NOT EXISTS issues (
  id TEXT PRIMARY KEY,
  paper_slug TEXT NOT NULL REFERENCES papers(slug),
  date TEXT NOT NULL,
  year INTEGER NOT NULL,
  month INTEGER NOT NULL,
  seq INTEGER NOT NULL,
  page_count INTEGER NOT NULL,
  thumbnail_url TEXT,
  ocr_excerpt TEXT,
  -- Link to this issue at the archive the scans came from (set by scripts/set-sources.py)
  source_url TEXT,
  -- Printed pages known to be missing from the scans, e.g. '1' or '5,6' (set by
  -- scripts/set-issue-notes.py). If it contains 1, no scan is the front page.
  missing_pages TEXT
);

-- Pages table. No OCR text here: it is read from R2 when needed.
-- id is date-ordered so FTS rowid order is publication order:
--   id = (days since 1800-01-01 of the issue date) * 4096 + slot
-- where slot is the next free slot for that date, assigned at ingest.
-- Never use AUTOINCREMENT-style ids for new pages; compute them with pageId().
CREATE TABLE IF NOT EXISTS pages (
  id INTEGER PRIMARY KEY,
  issue_id TEXT NOT NULL REFERENCES issues(id),
  paper_slug TEXT NOT NULL,
  year INTEGER NOT NULL,
  page_num INTEGER NOT NULL,
  image_url TEXT NOT NULL,
  thumbnail_url TEXT,
  -- 1 = page text is in ocr_search
  has_text INTEGER NOT NULL DEFAULT 0,
  -- 1 = a duplicate scan of another page in the same issue. Never indexed in ocr_search.
  is_duplicate INTEGER NOT NULL DEFAULT 0,
  -- Page number as printed in the paper, when it differs from page_num (the scan's
  -- position) or has been checked. NULL = not recorded: assume page_num unless the
  -- issue has missing_pages. Set by scripts/set-issue-notes.py.
  printed_page INTEGER
);

-- Reader-facing notes about an issue's condition: misdated mastheads, missing or damaged
-- pages. Shown on the issue page. Duplicate scans are not noted here: they are hidden
-- silently with pages.is_duplicate. Owned by scripts/set-issue-notes.py, which replaces
-- every row from data/issue-notes.csv.
CREATE TABLE IF NOT EXISTS issue_notes (
  paper_slug TEXT NOT NULL,
  date TEXT NOT NULL,
  -- 'misdated' | 'missing_pages' | 'damaged' | 'other'
  kind TEXT NOT NULL,
  note TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_issue_notes_issue ON issue_notes(paper_slug, date);

-- Issues moved to a corrected date (dangerouspress-ingest build/redate_issue.py). The old
-- issue URL 301s to the new one, so links and citations keep working.
CREATE TABLE IF NOT EXISTS issue_redirects (
  paper_slug TEXT NOT NULL,
  old_date TEXT NOT NULL,
  new_date TEXT NOT NULL,
  PRIMARY KEY (paper_slug, old_date)
);

-- Indexes
CREATE INDEX IF NOT EXISTS idx_issues_year ON issues(year);
CREATE INDEX IF NOT EXISTS idx_issues_paper ON issues(paper_slug);
CREATE INDEX IF NOT EXISTS idx_issues_date ON issues(date);
CREATE INDEX IF NOT EXISTS idx_issues_paper_date ON issues(paper_slug, date);
CREATE INDEX IF NOT EXISTS idx_issues_paper_seq ON issues(paper_slug, seq);
CREATE INDEX IF NOT EXISTS idx_issues_month_day ON issues(substr(date, 6, 5));
CREATE UNIQUE INDEX IF NOT EXISTS idx_pages_issue_page ON pages(issue_id, page_num);
CREATE INDEX IF NOT EXISTS idx_pages_image_url ON pages(image_url);

-- Contentless FTS5 index. rowid = pages.id.
--   ocr_text: page text (indexed only, not stored)
--   facets:   filter tokens "p{paper slug without dashes} y{year}", e.g. "pchicagodefender y1925"
-- No triggers: writers insert/delete rows here explicitly alongside pages.has_text.
CREATE VIRTUAL TABLE IF NOT EXISTS ocr_search USING fts5(
  ocr_text,
  facets,
  content='',
  contentless_delete=1,
  tokenize='porter unicode61'
);

-- Rank by text only: facet tokens must not affect bm25 (rarer years would score higher)
INSERT INTO ocr_search(ocr_search, rank) VALUES ('rank', 'bm25(1.0, 0.0)');

-- Key/value state for admin tools
CREATE TABLE IF NOT EXISTS ocr_stats (
  key TEXT PRIMARY KEY,
  value TEXT,
  updated_at TEXT
);
