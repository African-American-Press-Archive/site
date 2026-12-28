-- One-time migration: issue condition data on the EXISTING remote D1.
--   issue_notes           reader-facing notes (misdated mastheads, damage, ...)
--   issues.missing_pages  printed pages missing from the scans, e.g. '1' or '5,6'
--   pages.printed_page    page number as printed, when it differs from page_num
-- All three are loaded by scripts/set-issue-notes.py from data/issue-notes.csv and
-- data/issue-pages.csv.
--
-- Run:  cd workers && npx wrangler d1 execute dangerouspress-db-v2 --remote \
--         --file=src/db/migrations/2026-10-09_add_issue_notes.sql
--
-- The ALTERs are NOT idempotent: a re-run errors "duplicate column name", which is
-- harmless and means the columns already exist.
CREATE TABLE IF NOT EXISTS issue_notes (
  paper_slug TEXT NOT NULL,
  date TEXT NOT NULL,
  kind TEXT NOT NULL,
  note TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_issue_notes_issue ON issue_notes(paper_slug, date);
ALTER TABLE issues ADD COLUMN missing_pages TEXT;
ALTER TABLE pages ADD COLUMN printed_page INTEGER;
