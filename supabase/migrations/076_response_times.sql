-- ============================================================
-- 076: tempo de resposta do vendedor.
--
-- accounts: horário de atendimento da empresa (por dia da semana,
-- com intervalos, ex. almoço), fuso, feriados e o limite (minutos
-- úteis) que marca uma espera como "Atrasado".
--
-- response_waits: cada vez que um cliente fica esperando um humano.
--   abre  → lead atribuído com cliente aguardando resposta
--         → cliente pede humano (handoff do bot)
--         → cliente escreve e o bot não está atendendo a conversa
--   fecha → primeira resposta humana (inbox, celular do número do
--           CRM ou repasse pelo número principal)
-- Enquanto o bot atende, o relógio do vendedor não corre. Os minutos
-- úteis são calculados no app (src/lib/response-time/business-time.ts).
-- ============================================================

ALTER TABLE accounts
  ADD COLUMN IF NOT EXISTS business_hours JSONB NOT NULL DEFAULT
    '{"0":[],"1":[["08:00","12:00"],["13:00","18:00"]],"2":[["08:00","12:00"],["13:00","18:00"]],"3":[["08:00","12:00"],["13:00","18:00"]],"4":[["08:00","12:00"],["13:00","18:00"]],"5":[["08:00","12:00"],["13:00","18:00"]],"6":[["08:00","12:00"]]}'::jsonb,
  ADD COLUMN IF NOT EXISTS business_timezone TEXT NOT NULL DEFAULT 'America/Sao_Paulo',
  ADD COLUMN IF NOT EXISTS business_holidays DATE[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS response_limit_minutes INTEGER NOT NULL DEFAULT 15,
  -- Liga/desliga etiquetas e avisos. Desligado, as esperas continuam
  -- sendo gravadas e aparecem no relatório.
  ADD COLUMN IF NOT EXISTS response_sla_on BOOLEAN NOT NULL DEFAULT TRUE;

ALTER TABLE accounts DROP CONSTRAINT IF EXISTS accounts_response_limit_range;
ALTER TABLE accounts ADD CONSTRAINT accounts_response_limit_range
  CHECK (response_limit_minutes BETWEEN 1 AND 1440);

CREATE TABLE IF NOT EXISTS response_waits (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  conversation_id UUID NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  contact_id UUID REFERENCES contacts(id) ON DELETE SET NULL,
  -- Responsável (auth user) quando a espera abriu / foi repassada.
  agent_id UUID,
  reason TEXT NOT NULL CHECK (reason IN ('assigned', 'human_requested', 'customer')),
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  answered_at TIMESTAMPTZ,
  answered_by UUID,
  -- Quando o cron viu que passou do limite (alerta enviado).
  late_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Uma espera aberta por conversa.
CREATE UNIQUE INDEX IF NOT EXISTS uq_response_waits_open
  ON response_waits(conversation_id) WHERE answered_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_response_waits_account_started
  ON response_waits(account_id, started_at);
CREATE INDEX IF NOT EXISTS idx_response_waits_open
  ON response_waits(account_id) WHERE answered_at IS NULL;

ALTER TABLE response_waits ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS response_waits_select ON response_waits;
CREATE POLICY response_waits_select ON response_waits FOR SELECT USING (
  is_account_member(account_id)
  AND EXISTS (
    SELECT 1 FROM conversations c
    WHERE c.id = response_waits.conversation_id
      AND can_see_conversation(c.account_id, c.assigned_agent_id)
  )
);
GRANT SELECT ON response_waits TO authenticated;
GRANT ALL ON response_waits TO service_role;

-- O bot está cuidando desta conversa agora?
CREATE OR REPLACE FUNCTION bot_is_handling(c conversations)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT NOT COALESCE(c.ai_autoreply_disabled, FALSE)
     AND (c.ai_paused_until IS NULL OR c.ai_paused_until <= now())
     AND c.human_requested_at IS NULL
     AND EXISTS (
       SELECT 1 FROM ai_configs a
       WHERE a.account_id = c.account_id AND a.is_active AND a.auto_reply_enabled
     )
$$;
ALTER FUNCTION bot_is_handling(conversations) OWNER TO postgres;

CREATE OR REPLACE FUNCTION open_response_wait(c conversations, why TEXT, at_time TIMESTAMPTZ)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO response_waits(account_id, conversation_id, contact_id, agent_id, reason, started_at)
  VALUES (c.account_id, c.id, c.contact_id, c.assigned_agent_id, why, COALESCE(at_time, now()))
  ON CONFLICT (conversation_id) WHERE answered_at IS NULL DO NOTHING;
END;
$$;
ALTER FUNCTION open_response_wait(conversations, TEXT, TIMESTAMPTZ) OWNER TO postgres;

-- Mensagens: cliente abre (se o bot não está atendendo), humano fecha.
CREATE OR REPLACE FUNCTION track_response_wait_message()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  c conversations;
BEGIN
  SELECT * INTO c FROM conversations WHERE id = NEW.conversation_id;
  IF NOT FOUND THEN RETURN NEW; END IF;

  IF NEW.sender_type = 'customer' THEN
    IF NOT bot_is_handling(c) THEN
      PERFORM open_response_wait(c, 'customer', NEW.created_at);
    END IF;
  ELSIF NEW.sender_type = 'agent' AND NEW.status IS DISTINCT FROM 'failed' THEN
    UPDATE response_waits
       SET answered_at = GREATEST(NEW.created_at, started_at),
           answered_by = NEW.sender_id
     WHERE conversation_id = NEW.conversation_id
       AND answered_at IS NULL;
  END IF;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  -- Métrica nunca pode derrubar a gravação de uma mensagem.
  RAISE WARNING 'track_response_wait_message: %', SQLERRM;
  RETURN NEW;
END;
$$;
ALTER FUNCTION track_response_wait_message() OWNER TO postgres;

DROP TRIGGER IF EXISTS track_response_wait_message ON messages;
CREATE TRIGGER track_response_wait_message
  AFTER INSERT ON messages
  FOR EACH ROW EXECUTE FUNCTION track_response_wait_message();

-- Conversas: pedido de humano abre; atribuição abre (se o cliente está
-- esperando) ou passa a espera aberta para o novo responsável.
CREATE OR REPLACE FUNCTION track_response_wait_conversation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.human_requested_at IS NOT NULL AND OLD.human_requested_at IS NULL THEN
    PERFORM open_response_wait(NEW, 'human_requested', NEW.human_requested_at);
  END IF;

  IF NEW.assigned_agent_id IS DISTINCT FROM OLD.assigned_agent_id
     AND NEW.assigned_agent_id IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM response_waits
               WHERE conversation_id = NEW.id AND answered_at IS NULL) THEN
      -- Repassada: o relógio do novo responsável começa agora.
      UPDATE response_waits
         SET agent_id = NEW.assigned_agent_id, started_at = now(), late_at = NULL
       WHERE conversation_id = NEW.id AND answered_at IS NULL;
    ELSIF NEW.last_inbound_at IS NOT NULL
          AND (NEW.last_reply_at IS NULL OR NEW.last_reply_at < NEW.last_inbound_at)
          AND NOT bot_is_handling(NEW) THEN
      PERFORM open_response_wait(NEW, 'assigned', now());
    END IF;
  END IF;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'track_response_wait_conversation: %', SQLERRM;
  RETURN NEW;
END;
$$;
ALTER FUNCTION track_response_wait_conversation() OWNER TO postgres;

DROP TRIGGER IF EXISTS track_response_wait_conversation ON conversations;
CREATE TRIGGER track_response_wait_conversation
  AFTER UPDATE OF human_requested_at, assigned_agent_id ON conversations
  FOR EACH ROW EXECUTE FUNCTION track_response_wait_conversation();

-- Notificação para os gerentes quando passa do limite.
ALTER TABLE notifications DROP CONSTRAINT IF EXISTS notifications_type_check;
ALTER TABLE notifications
  ADD CONSTRAINT notifications_type_check
  CHECK (type IN ('conversation_assigned', 'reminder_due', 'response_late'));
