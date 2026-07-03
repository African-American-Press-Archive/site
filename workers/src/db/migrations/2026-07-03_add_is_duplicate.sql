-- One-time migration: add pages.is_duplicate to the EXISTING remote D1.
-- schema.sql only CREATEs tables IF NOT EXISTS, so it will not add a column to a
-- table that already exists — this ALTER must be run once against the live DB.
--
-- Run:  cd workers && npx wrangler d1 execute dangerouspress-db --remote \
--         --file=src/db/migrations/2026-07-03_add_is_duplicate.sql
--
-- ALTER ... ADD COLUMN is NOT idempotent; it errors "duplicate column name" if
-- re-run. That's expected/harmless — it means the column already exists.
ALTER TABLE pages ADD COLUMN is_duplicate INTEGER NOT NULL DEFAULT 0;
