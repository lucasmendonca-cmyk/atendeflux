-- ============================================================
-- 073 — Bot keeps answering conversations assigned to a person
--
-- bot_settings.reply_when_assigned: when true (default), assigning a
-- conversation to an agent no longer silences the bot. The pause after
-- a human reply (human_idle_minutes) still applies. Idempotent.
-- ============================================================

ALTER TABLE bot_settings
  ADD COLUMN IF NOT EXISTS reply_when_assigned boolean NOT NULL DEFAULT true;
