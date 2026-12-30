-- ============================================================
-- 074 — Reminders on the customer card
--
-- A reminder is a contact note with a date: "retornar documentação
-- dia 20". When remind_at passes, the bot cron (/api/bot/cron) creates
-- an in-app notification for the note's author and sends a WhatsApp to
-- the owner's main number (bot_settings.admin_phone).
--
--   contact_notes.remind_at    when to remind (NULL = plain note)
--   contact_notes.reminded_at  set once the reminder fired (claim)
--   contact_notes.done_at      marked done on the card
--
-- notifications.type gains 'reminder_due'. Idempotent.
-- ============================================================

ALTER TABLE contact_notes
  ADD COLUMN IF NOT EXISTS remind_at   timestamptz,
  ADD COLUMN IF NOT EXISTS reminded_at timestamptz,
  ADD COLUMN IF NOT EXISTS done_at     timestamptz;

CREATE INDEX IF NOT EXISTS idx_contact_notes_due
  ON contact_notes (remind_at)
  WHERE remind_at IS NOT NULL AND reminded_at IS NULL AND done_at IS NULL;

ALTER TABLE notifications DROP CONSTRAINT IF EXISTS notifications_type_check;
ALTER TABLE notifications
  ADD CONSTRAINT notifications_type_check
  CHECK (type IN ('conversation_assigned', 'reminder_due'));
