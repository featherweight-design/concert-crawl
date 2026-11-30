-- Add a venue, Guide step: the draft's page list ticks off as each page is read.
--
-- The guide draft reads the venue's FAQ, accessibility and policy pages a few
-- seconds apart inside one request, so the card cannot see which page the
-- draft is on. This row holds that between the draft call and the card's
-- polls. One row per venue (a second draft replaces it); the API deletes it
-- when the draft call ends and sweeps one older than ten minutes on read, so
-- a call that dies cannot leave it behind.
--
-- Expand-only: a new table, read and written only by code that ships with this
-- migration. No existing row or column changes.
--
-- Down:
--   DROP TABLE IF EXISTS venue_guide_draft_progress;
CREATE TABLE IF NOT EXISTS "venue_guide_draft_progress" (
  "venue_id" uuid PRIMARY KEY NOT NULL REFERENCES "venues"("id") ON DELETE CASCADE,
  "run_id" text NOT NULL,
  "attempts" jsonb NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
