-- One-time migration: add issues.source_url to the EXISTING remote D1.
-- schema.sql only CREATEs tables IF NOT EXISTS, so it will not add a column to a
-- table that already exists — this ALTER must be run once against the live DB.
--
-- Run:  cd workers && npx wrangler d1 execute dangerouspress-db-v2 --remote \
--         --file=src/db/migrations/2026-10-01_add_issue_source_url.sql
--
-- ALTER ... ADD COLUMN is NOT idempotent; it errors "duplicate column name" if
-- re-run. That's expected/harmless — it means the column already exists.
ALTER TABLE issues ADD COLUMN source_url TEXT;
