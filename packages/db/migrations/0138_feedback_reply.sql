-- Admin redesign 5d and Phase 6: one reply per feedback item.
--
-- Expand-only: three nullable columns, NULL on every existing row, which reads
-- as "not replied to". `reply_body` is the admin's words, `replied_at` when it
-- went out and `replied_by` who sent it: a Clerk user id as text with no
-- foreign key, the same shape as `resolved_by` (0117), declared in
-- USER_DATA_REGISTRY. Reopening an item keeps all three, because the reply was
-- sent whatever happens to the item next.
--
-- The email that carries the reply gets its kill-switch row, enabled like
-- every other template key (0054).
--
-- Down:
--   DELETE FROM email_template_config WHERE template_key = 'feedback_reply';
--   ALTER TABLE feedback DROP COLUMN IF EXISTS replied_by,
--     DROP COLUMN IF EXISTS replied_at,
--     DROP COLUMN IF EXISTS reply_body;
ALTER TABLE "feedback"
  ADD COLUMN IF NOT EXISTS "reply_body" text,
  ADD COLUMN IF NOT EXISTS "replied_at" timestamp with time zone,
  ADD COLUMN IF NOT EXISTS "replied_by" text;
--> statement-breakpoint
INSERT INTO email_template_config (template_key, enabled)
VALUES ('feedback_reply', true)
ON CONFLICT (template_key) DO NOTHING;
