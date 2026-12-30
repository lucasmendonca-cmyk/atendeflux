-- 077: conversa/card finalizado encerra a espera de atendimento.
--
-- Antes, uma espera só fechava com a 1ª resposta humana. Se a conversa
-- fosse fechada (status 'closed') ou o card marcado como ganho/perdido sem
-- resposta, o "Atrasado" ficava preso. Agora essas esperas são encerradas
-- com closed_reason preenchido e ficam fora do relatório.

ALTER TABLE response_waits
  ADD COLUMN IF NOT EXISTS closed_reason TEXT;
ALTER TABLE response_waits DROP CONSTRAINT IF EXISTS response_waits_closed_reason_check;
ALTER TABLE response_waits
  ADD CONSTRAINT response_waits_closed_reason_check
  CHECK (closed_reason IS NULL OR closed_reason IN ('conversation_closed', 'deal_closed'));

CREATE OR REPLACE FUNCTION close_response_waits(conv UUID, why TEXT)
RETURNS VOID
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  UPDATE response_waits
     SET answered_at = GREATEST(now(), started_at),
         closed_reason = why
   WHERE conversation_id = conv
     AND answered_at IS NULL;
$$;
ALTER FUNCTION close_response_waits(UUID, TEXT) OWNER TO postgres;

-- Conversa fechada.
CREATE OR REPLACE FUNCTION close_wait_on_conversation_closed()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.status = 'closed' AND OLD.status IS DISTINCT FROM 'closed' THEN
    PERFORM close_response_waits(NEW.id, 'conversation_closed');
  END IF;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'close_wait_on_conversation_closed: %', SQLERRM;
  RETURN NEW;
END;
$$;
ALTER FUNCTION close_wait_on_conversation_closed() OWNER TO postgres;

DROP TRIGGER IF EXISTS close_wait_on_conversation_closed ON conversations;
CREATE TRIGGER close_wait_on_conversation_closed
  AFTER UPDATE OF status ON conversations
  FOR EACH ROW EXECUTE FUNCTION close_wait_on_conversation_closed();

-- Card ganho/perdido.
CREATE OR REPLACE FUNCTION close_wait_on_deal_closed()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.status IN ('won', 'lost') AND OLD.status IS DISTINCT FROM NEW.status THEN
    IF NEW.conversation_id IS NOT NULL THEN
      PERFORM close_response_waits(NEW.conversation_id, 'deal_closed');
    ELSIF NEW.contact_id IS NOT NULL THEN
      -- Card criado sem conversa ligada: fecha pelas conversas do contato.
      UPDATE response_waits
         SET answered_at = GREATEST(now(), started_at), closed_reason = 'deal_closed'
       WHERE contact_id = NEW.contact_id AND account_id = NEW.account_id
         AND answered_at IS NULL;
    END IF;
  END IF;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'close_wait_on_deal_closed: %', SQLERRM;
  RETURN NEW;
END;
$$;
ALTER FUNCTION close_wait_on_deal_closed() OWNER TO postgres;

DROP TRIGGER IF EXISTS close_wait_on_deal_closed ON deals;
CREATE TRIGGER close_wait_on_deal_closed
  AFTER UPDATE OF status ON deals
  FOR EACH ROW EXECUTE FUNCTION close_wait_on_deal_closed();

-- Limpa as esperas que já estão presas.
UPDATE response_waits w
   SET answered_at = GREATEST(now(), w.started_at),
       closed_reason = 'conversation_closed'
  FROM conversations c
 WHERE c.id = w.conversation_id
   AND c.status = 'closed'
   AND w.answered_at IS NULL;

UPDATE response_waits w
   SET answered_at = GREATEST(now(), w.started_at),
       closed_reason = 'deal_closed'
 WHERE w.answered_at IS NULL
   AND EXISTS (SELECT 1 FROM deals d
                WHERE d.account_id = w.account_id
                  AND (d.conversation_id = w.conversation_id
                       OR (d.conversation_id IS NULL AND d.contact_id = w.contact_id))
                  AND d.status IN ('won', 'lost'))
   AND NOT EXISTS (SELECT 1 FROM deals d
                    WHERE d.account_id = w.account_id
                      AND (d.conversation_id = w.conversation_id
                           OR (d.conversation_id IS NULL AND d.contact_id = w.contact_id))
                      AND d.status = 'open');
