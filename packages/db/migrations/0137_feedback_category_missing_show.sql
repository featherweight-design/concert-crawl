-- A seventh `feedback_category`: a fan telling us about a show at a venue we
-- check that is not listed ("Missing a show?", plan 2026-12-01-missing-show).
--
-- The report's fields live in `metadata.show` (venueId, artist, eventDate,
-- optional link), validated by POST /v1/feedback. No new column: the second
-- statement indexes the grouping key, (venue, date), that repeat reports and
-- the end-of-crawl matcher look up.
--
-- Expand-only. ALTER TYPE ... ADD VALUE runs inside drizzle's migration
-- transaction, and a value added there cannot be USED until that transaction
-- commits, so nothing in this file, or in any migration applied in the same
-- run, may reference 'missing_show'. That is why the index is partial on the
-- payload's presence (`metadata ? 'show'`) rather than on the category.
-- IF NOT EXISTS makes a retried run safe. `feedback` is small (hundreds of
-- rows), so a plain CREATE INDEX holds its lock for a moment only.
--
-- Down (the enum value cannot be dropped without recreating the type; it is
-- harmless left in place):
--   DROP INDEX IF EXISTS feedback_missing_show_key_idx;
ALTER TYPE feedback_category ADD VALUE IF NOT EXISTS 'missing_show';
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "feedback_missing_show_key_idx"
  ON "feedback" ((metadata -> 'show' ->> 'venueId'), (metadata -> 'show' ->> 'eventDate'))
  WHERE metadata ? 'show';
