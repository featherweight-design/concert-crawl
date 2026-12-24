-- How many times a poster's link (/I/<CODE>) was opened. Once sign-up is open
-- to everyone nobody redeems a code, so seats stop saying which poster works.
--
-- Expand-only: a new column with a default.
--
-- Down: ALTER TABLE invite_codes DROP COLUMN IF EXISTS scan_count;
ALTER TABLE "invite_codes"
  ADD COLUMN IF NOT EXISTS "scan_count" integer DEFAULT 0 NOT NULL;
