-- One-time migration: issue_redirects on the EXISTING remote D1. Idempotent.
-- Rows are written by dangerouspress-ingest build/redate_issue.py when an issue moves to a
-- corrected date; the issue page handler 301s the old URL to the new one.
--
-- Run:  cd workers && npx wrangler d1 execute dangerouspress-db-v2 --remote \
--         --file=src/db/migrations/2026-10-09_add_issue_redirects.sql
CREATE TABLE IF NOT EXISTS issue_redirects (
  paper_slug TEXT NOT NULL,
  old_date TEXT NOT NULL,
  new_date TEXT NOT NULL,
  PRIMARY KEY (paper_slug, old_date)
);
