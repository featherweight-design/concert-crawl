-- Merged duplicate nights keep the names the deleted row carried.
--
-- A duplicate-night merge unions the donor's artist names into the keeper's
-- bill, then deletes the donor. The next crawl of the keeper's own source
-- wrote its own reading of the bill and dropped those names for good. This
-- column records the names a merge folded in so the crawl can union them back
-- into the bill it writes. Cleared when an admin saves the lineup.
--
-- No backfill: rows merged before this keep what they have (the donors are
-- gone, so those names cannot be recovered).
--
-- Expand-only: one nullable jsonb column, no default, so no table rewrite and
-- no existing row or reader changes.
--
-- Down:
--   ALTER TABLE "events" DROP COLUMN IF EXISTS "bill_merged_names";

ALTER TABLE "events" ADD COLUMN IF NOT EXISTS "bill_merged_names" jsonb;
