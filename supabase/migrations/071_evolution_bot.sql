-- ============================================================
-- 071 — WhatsApp via Evolution API (QR code) + bot extensions
--
--   * bot_settings: per-account knobs for the auto-reply bot that the
--     owner edits on Settings → AI: fallback provider, admin number,
--     human-inactivity window, handoff reminders, messages, and which
--     Kanban stages the bot may move a deal to.
--   * conversations: per-thread bot state (paused until, human request
--     + reminder bookkeeping).
--   * bot_admin_alerts: WhatsApp ids of the alerts sent to the admin
--     number, so a reply that quotes an alert maps to its conversation.
--   * ai_configs: auto-reply cap may now be 0 (= unlimited) up to 1000.
--
-- Idempotent.
-- ============================================================

CREATE TABLE IF NOT EXISTS bot_settings (
  account_id                 uuid PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  -- Fallback LLM (OpenAI-compatible, e.g. a local Ollama). Used when the
  -- primary provider errors, times out or is rate limited.
  fallback_enabled           boolean NOT NULL DEFAULT false,
  fallback_base_url          text,
  fallback_model             text,
  fallback_api_key           text,               -- AES-256-GCM, may be null (Ollama)
  -- Owner's personal number (digits, with country code). Receives the
  -- handoff alerts and is the command channel (#bot, #pausar, ...).
  admin_phone                text,
  -- Minutes after the human's last reply before the bot answers again.
  -- 0 = never resumes on its own (only #bot / the inbox toggle).
  human_idle_minutes         integer NOT NULL DEFAULT 30 CHECK (human_idle_minutes BETWEEN 0 AND 10080),
  reminder_interval_minutes  integer NOT NULL DEFAULT 10 CHECK (reminder_interval_minutes BETWEEN 1 AND 1440),
  reminder_max               integer NOT NULL DEFAULT 5  CHECK (reminder_max BETWEEN 0 AND 50),
  handoff_alert_template     text NOT NULL DEFAULT '🙋 {nome} quer falar com um humano',
  handoff_customer_message   text NOT NULL DEFAULT 'Certo! Vou chamar um atendente, só um instante 🙂',
  busy_message               text NOT NULL DEFAULT 'No momento todos os atendentes estão ocupados 🙏 Posso ir tirando suas dúvidas por aqui, e assim que possível um atendente entra na conversa.',
  -- Kanban automation. Empty array = bot may move to any stage of the
  -- default pipeline.
  kanban_enabled             boolean NOT NULL DEFAULT true,
  default_pipeline_id        uuid REFERENCES pipelines(id) ON DELETE SET NULL,
  allowed_stage_ids          uuid[] NOT NULL DEFAULT '{}',
  created_at                 timestamptz NOT NULL DEFAULT now(),
  updated_at                 timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE bot_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS bot_settings_select ON bot_settings;
CREATE POLICY bot_settings_select ON bot_settings FOR SELECT
  USING (is_account_member(account_id));
DROP POLICY IF EXISTS bot_settings_insert ON bot_settings;
CREATE POLICY bot_settings_insert ON bot_settings FOR INSERT
  WITH CHECK (is_account_member(account_id, 'admin'));
DROP POLICY IF EXISTS bot_settings_update ON bot_settings;
CREATE POLICY bot_settings_update ON bot_settings FOR UPDATE
  USING (is_account_member(account_id, 'admin'));
DROP POLICY IF EXISTS bot_settings_delete ON bot_settings;
CREATE POLICY bot_settings_delete ON bot_settings FOR DELETE
  USING (is_account_member(account_id, 'admin'));

GRANT SELECT, INSERT, UPDATE, DELETE ON bot_settings TO authenticated;
GRANT ALL ON bot_settings TO service_role;

ALTER TABLE conversations ADD COLUMN IF NOT EXISTS ai_paused_until        timestamptz;
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS human_requested_at     timestamptz;
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS human_last_reply_at    timestamptz;
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS handoff_reminders_sent integer NOT NULL DEFAULT 0;
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS handoff_last_alert_at  timestamptz;

CREATE INDEX IF NOT EXISTS idx_conversations_human_requested
  ON conversations(human_requested_at) WHERE human_requested_at IS NOT NULL;

CREATE TABLE IF NOT EXISTS bot_admin_alerts (
  message_id       text PRIMARY KEY,
  account_id       uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  conversation_id  uuid NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  created_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_bot_admin_alerts_account
  ON bot_admin_alerts(account_id, created_at DESC);

ALTER TABLE bot_admin_alerts ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS bot_admin_alerts_select ON bot_admin_alerts;
CREATE POLICY bot_admin_alerts_select ON bot_admin_alerts FOR SELECT
  USING (is_account_member(account_id));
REVOKE ALL ON TABLE bot_admin_alerts FROM anon;
GRANT SELECT ON bot_admin_alerts TO authenticated;
GRANT ALL ON bot_admin_alerts TO service_role;

-- Auto-reply cap: 0 = unlimited.
DO $$
DECLARE c text;
BEGIN
  FOR c IN
    SELECT conname FROM pg_constraint
    WHERE conrelid = 'ai_configs'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%auto_reply_max_per_conversation%'
  LOOP
    EXECUTE format('ALTER TABLE ai_configs DROP CONSTRAINT %I', c);
  END LOOP;
END $$;

ALTER TABLE ai_configs DROP CONSTRAINT IF EXISTS ai_configs_auto_reply_max_check;
ALTER TABLE ai_configs
  ADD CONSTRAINT ai_configs_auto_reply_max_check
  CHECK (auto_reply_max_per_conversation BETWEEN 0 AND 1000);

-- redeem_invitation (047) refuses to delete a joining user's old account
-- while it still holds data; teach it about the two new tables.
CREATE OR REPLACE FUNCTION public.redeem_invitation(
  p_token_hash TEXT
) RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller_id UUID := auth.uid();
  v_inv account_invitations%ROWTYPE;
  v_old_account_id UUID;
  v_old_account_owner UUID;
  v_has_other_members BOOLEAN;
  v_has_data BOOLEAN;
BEGIN
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Unauthorized' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_inv
  FROM account_invitations
  WHERE token_hash = p_token_hash
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invitation not found' USING ERRCODE = '22023';
  END IF;
  IF v_inv.accepted_at IS NOT NULL THEN
    RAISE EXCEPTION 'Invitation has already been redeemed'
      USING ERRCODE = '22023';
  END IF;
  IF v_inv.expires_at <= NOW() THEN
    RAISE EXCEPTION 'Invitation has expired' USING ERRCODE = '22023';
  END IF;

  SELECT p.account_id, a.owner_user_id
  INTO v_old_account_id, v_old_account_owner
  FROM profiles p
  JOIN accounts a ON a.id = p.account_id
  WHERE p.user_id = v_caller_id
  FOR UPDATE OF p, a;

  IF v_old_account_id IS NULL THEN
    RAISE EXCEPTION 'Caller has no profile' USING ERRCODE = '42501';
  END IF;

  IF v_old_account_id = v_inv.account_id THEN
    RAISE EXCEPTION 'You are already a member of this account'
      USING ERRCODE = '23505';
  END IF;

  IF v_old_account_owner <> v_caller_id THEN
    RAISE EXCEPTION 'You are already in a shared account; sign up with a different email to join this one'
      USING ERRCODE = '23505';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM profiles
    WHERE account_id = v_old_account_id
      AND user_id <> v_caller_id
  ) INTO v_has_other_members;

  IF v_has_other_members THEN
    RAISE EXCEPTION 'Your account has other members; remove them or transfer ownership before joining another account'
      USING ERRCODE = '23505';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM contacts WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM conversations WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM broadcasts WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM automations WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM automation_logs WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM automation_pending_executions WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM flows WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM flow_runs WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM pipelines WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM deals WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM message_templates WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM tags WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM custom_fields WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM contact_notes WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM whatsapp_config WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM api_keys WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM webhook_endpoints WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM quick_replies WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM notifications WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM ai_configs WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM ai_knowledge_documents WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM ai_knowledge_chunks WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM ai_usage_log WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM bot_settings WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM bot_admin_alerts WHERE account_id = v_old_account_id
    LIMIT 1
  ) INTO v_has_data;

  IF v_has_data THEN
    RAISE EXCEPTION 'Your account already contains data; sign up with a different email to join this one'
      USING ERRCODE = '23505';
  END IF;

  UPDATE profiles
  SET account_id = v_inv.account_id,
      account_role = v_inv.role
  WHERE user_id = v_caller_id;

  UPDATE account_invitations
  SET accepted_at = NOW(),
      accepted_by_user_id = v_caller_id
  WHERE id = v_inv.id;

  DELETE FROM accounts WHERE id = v_old_account_id;

  RETURN v_inv.account_id;
END;
$$;
REVOKE ALL ON FUNCTION public.redeem_invitation(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.redeem_invitation(TEXT) TO authenticated;
