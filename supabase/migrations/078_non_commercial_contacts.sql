-- 078: contatos "Não comerciais" e exclusão de notificações.
--
-- contacts.non_commercial = TRUE marca conversas pessoais/não comerciais:
--   * não abrem espera de atendimento (relógio, alerta, relatório);
--   * esperas abertas são encerradas na hora em que o contato é marcado;
--   * o app esconde da Inbox principal e do Kanban e o bot não responde.
-- Também libera o usuário a excluir as próprias notificações.

ALTER TABLE contacts
  ADD COLUMN IF NOT EXISTS non_commercial BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE response_waits DROP CONSTRAINT IF EXISTS response_waits_closed_reason_check;
ALTER TABLE response_waits
  ADD CONSTRAINT response_waits_closed_reason_check
  CHECK (closed_reason IS NULL OR closed_reason IN ('conversation_closed', 'deal_closed', 'non_commercial'));

CREATE OR REPLACE FUNCTION open_response_wait(c conversations, why TEXT, at_time TIMESTAMPTZ)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM contacts WHERE id = c.contact_id AND non_commercial) THEN
    RETURN;
  END IF;
  INSERT INTO response_waits(account_id, conversation_id, contact_id, agent_id, reason, started_at)
  VALUES (c.account_id, c.id, c.contact_id, c.assigned_agent_id, why, COALESCE(at_time, now()))
  ON CONFLICT (conversation_id) WHERE answered_at IS NULL DO NOTHING;
END;
$$;
ALTER FUNCTION open_response_wait(conversations, TEXT, TIMESTAMPTZ) OWNER TO postgres;

CREATE OR REPLACE FUNCTION close_wait_on_non_commercial()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.non_commercial AND NOT COALESCE(OLD.non_commercial, FALSE) THEN
    UPDATE response_waits
       SET answered_at = GREATEST(now(), started_at), closed_reason = 'non_commercial'
     WHERE contact_id = NEW.id AND account_id = NEW.account_id
       AND answered_at IS NULL;
  END IF;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'close_wait_on_non_commercial: %', SQLERRM;
  RETURN NEW;
END;
$$;
ALTER FUNCTION close_wait_on_non_commercial() OWNER TO postgres;

DROP TRIGGER IF EXISTS close_wait_on_non_commercial ON contacts;
CREATE TRIGGER close_wait_on_non_commercial
  AFTER UPDATE OF non_commercial ON contacts
  FOR EACH ROW EXECUTE FUNCTION close_wait_on_non_commercial();

-- Notificações: o destinatário pode excluir as próprias.
DROP POLICY IF EXISTS notifications_delete ON notifications;
CREATE POLICY notifications_delete ON notifications FOR DELETE
  USING (auth.uid() = user_id);
GRANT DELETE ON notifications TO authenticated;
