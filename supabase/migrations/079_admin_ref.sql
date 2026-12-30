-- 079: número curto por conversa nos alertas do número principal.
--
-- Cada pedido de humano ganha um número pequeno (#1, #2…), o menor livre
-- entre as conversas aguardando. O dono usa "#bot 2", "#pausar 2" ou
-- "#2 texto" sem precisar citar o alerta. O número continua valendo
-- (pela atribuição mais recente) depois que a conversa sai da fila.

ALTER TABLE conversations
  ADD COLUMN IF NOT EXISTS admin_ref SMALLINT,
  ADD COLUMN IF NOT EXISTS admin_ref_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_conversations_admin_ref
  ON conversations(account_id, admin_ref, admin_ref_at DESC)
  WHERE admin_ref IS NOT NULL;
