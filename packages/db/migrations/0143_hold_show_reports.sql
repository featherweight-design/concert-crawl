-- "Approve every show report myself": while it is on, a fan report that
-- reaches its confirms waits for an admin instead of changing the show.
-- Expand-only: a setting that starts off, and a stamp that starts empty.
ALTER TABLE "admin_settings" ADD COLUMN IF NOT EXISTS "approve_reports_myself" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "event_reports" ADD COLUMN IF NOT EXISTS "held_for_admin_at" timestamp with time zone;
