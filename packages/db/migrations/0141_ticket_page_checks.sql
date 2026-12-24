-- Admin addendum 12: the last time an admin had us read a show's ticket page.
--
-- One row per show, replaced by each new check, so a check outlives the page
-- that started it and a seller's refusal can hold until the next day. `host`
-- is the seller's, so a refusal on one show holds for its other shows too.
-- `ticket_url` is the link that was read: a row for an older link is ignored.
--
-- Expand-only: a new table, nothing existing changes.
--
-- Down:
--   DROP TABLE IF EXISTS ticket_page_checks;
CREATE TABLE IF NOT EXISTS "ticket_page_checks" (
  "event_id" uuid PRIMARY KEY REFERENCES "events"("id") ON DELETE CASCADE,
  "ticket_url" text NOT NULL,
  "host" text NOT NULL,
  "state" text NOT NULL,
  "price_min" numeric(10, 2),
  "price_max" numeric(10, 2),
  "price_label" text,
  "fees" text,
  "http_status" integer,
  "started_at" timestamp with time zone NOT NULL,
  "finished_at" timestamp with time zone,
  CONSTRAINT "ticket_page_checks_state_check" CHECK ("state" IN
    ('checking', 'price', 'no_price', 'not_allowed', 'refused', 'failed')),
  CONSTRAINT "ticket_page_checks_fees_check" CHECK
    ("fees" IS NULL OR "fees" IN ('extra', 'included'))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "ticket_page_checks_host_state_idx"
  ON "ticket_page_checks" ("host", "state");
