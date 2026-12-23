-- Two admin rulings (Hugh, 2026-11-24): a venue can be paused as off-season,
-- and a running Crawl all can be stopped, which marks the venues it had not
-- reached as skipped.
--
-- Expand-only. The pause reason check is replaced by one that also takes
-- 'off_season', so every stored row still passes it. `venues` is a few dozen
-- rows, so re-checking them holds its lock for a moment only.
--
-- 'skipped' is a new `crawl_trigger_status`. A value added by ALTER TYPE ...
-- ADD VALUE cannot be used in the transaction that added it, so nothing here,
-- or in a migration applied in the same run, may use it. IF NOT EXISTS makes a
-- retried run safe.
--
-- Down: move every `off_season` venue to `other` with a note, then put the
-- three-reason check back. The enum value cannot be dropped and is harmless.
ALTER TABLE "venues" DROP CONSTRAINT IF EXISTS "venues_crawl_pause_reason_check";
--> statement-breakpoint
ALTER TABLE "venues" ADD CONSTRAINT "venues_crawl_pause_reason_check"
  CHECK ("crawl_pause_reason" IS NULL OR "crawl_pause_reason" IN
    ('waiting_on_permission', 'off_season', 'site_broken_or_moved', 'other'));
--> statement-breakpoint
ALTER TYPE crawl_trigger_status ADD VALUE IF NOT EXISTS 'skipped';
