-- ============================================================
-- 075: o que os agentes (vendedores) enxergam + quem pode atribuir.
--
-- accounts.agent_visibility (o gerente escolhe em Configurações →
-- Membros da equipe):
--   'all'            → agentes veem todas as conversas, contatos e cards
--   'own'            → só o que está atribuído a eles (ou que criaram)
--   'own_unassigned' → os deles + os que ainda não têm responsável
-- Admin e proprietário sempre veem tudo. Visualizador segue a mesma
-- regra dos agentes. Service role (webhook, bot, cron) não é afetado.
--
-- Atribuição: agente/visualizador só pode atribuir a si mesmo (ou
-- tirar a própria atribuição). Não pode passar para outro colega nem
-- tirar a de outro. Vale para conversas e para o vendedor do card.
-- ============================================================

ALTER TABLE accounts
  ADD COLUMN IF NOT EXISTS agent_visibility TEXT NOT NULL DEFAULT 'all';

ALTER TABLE accounts DROP CONSTRAINT IF EXISTS accounts_agent_visibility_check;
ALTER TABLE accounts ADD CONSTRAINT accounts_agent_visibility_check
  CHECK (agent_visibility IN ('all', 'own', 'own_unassigned'));

CREATE INDEX IF NOT EXISTS idx_conversations_assigned_agent
  ON conversations(assigned_agent_id);

-- Visibilidade efetiva do usuário atual nesta conta:
--   'all' para admin+/conta liberada; senão o modo da conta.
--   NULL quando não é membro.
CREATE OR REPLACE FUNCTION my_visibility(target_account_id UUID)
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE
           WHEN p.account_role IN ('owner', 'admin') THEN 'all'
           ELSE COALESCE(a.agent_visibility, 'all')
         END
  FROM profiles p
  JOIN accounts a ON a.id = p.account_id
  WHERE p.user_id = auth.uid()
    AND p.account_id = target_account_id
  LIMIT 1
$$;

CREATE OR REPLACE FUNCTION can_see_conversation(
  target_account_id UUID,
  assignee UUID
) RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE my_visibility(target_account_id)
           WHEN 'all' THEN TRUE
           WHEN 'own' THEN assignee = auth.uid()
           WHEN 'own_unassigned' THEN assignee IS NULL OR assignee = auth.uid()
           ELSE FALSE
         END
$$;

CREATE OR REPLACE FUNCTION can_see_deal(
  target_account_id UUID,
  assignee_profile UUID
) RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE my_visibility(target_account_id)
           WHEN 'all' THEN TRUE
           WHEN 'own' THEN assignee_profile IS NOT NULL AND assignee_profile IN (
             SELECT id FROM profiles WHERE user_id = auth.uid())
           WHEN 'own_unassigned' THEN assignee_profile IS NULL OR assignee_profile IN (
             SELECT id FROM profiles WHERE user_id = auth.uid())
           ELSE FALSE
         END
$$;

CREATE OR REPLACE FUNCTION can_see_contact(
  target_account_id UUID,
  target_contact_id UUID,
  creator UUID
) RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  mode TEXT := my_visibility(target_account_id);
  me_profile UUID;
BEGIN
  IF mode IS NULL THEN RETURN FALSE; END IF;
  IF mode = 'all' THEN RETURN TRUE; END IF;
  IF creator = auth.uid() THEN RETURN TRUE; END IF;

  SELECT id INTO me_profile FROM profiles WHERE user_id = auth.uid() LIMIT 1;

  IF EXISTS (SELECT 1 FROM conversations c
             WHERE c.contact_id = target_contact_id AND c.assigned_agent_id = auth.uid())
     OR EXISTS (SELECT 1 FROM deals d
                WHERE d.contact_id = target_contact_id AND d.assigned_to = me_profile) THEN
    RETURN TRUE;
  END IF;

  IF mode = 'own_unassigned' THEN
    -- Sem responsável = nenhuma conversa atribuída a outra pessoa.
    RETURN NOT EXISTS (SELECT 1 FROM conversations c
                       WHERE c.contact_id = target_contact_id
                         AND c.assigned_agent_id IS NOT NULL);
  END IF;
  RETURN FALSE;
END;
$$;

ALTER FUNCTION my_visibility(UUID) OWNER TO postgres;
ALTER FUNCTION can_see_conversation(UUID, UUID) OWNER TO postgres;
ALTER FUNCTION can_see_deal(UUID, UUID) OWNER TO postgres;
ALTER FUNCTION can_see_contact(UUID, UUID, UUID) OWNER TO postgres;
GRANT EXECUTE ON FUNCTION my_visibility(UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION can_see_conversation(UUID, UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION can_see_deal(UUID, UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION can_see_contact(UUID, UUID, UUID) TO authenticated, service_role;

-- ---- políticas de leitura --------------------------------------
DROP POLICY IF EXISTS conversations_select ON conversations;
CREATE POLICY conversations_select ON conversations FOR SELECT USING (
  is_account_member(account_id) AND can_see_conversation(account_id, assigned_agent_id)
);

DROP POLICY IF EXISTS deals_select ON deals;
CREATE POLICY deals_select ON deals FOR SELECT USING (
  is_account_member(account_id) AND can_see_deal(account_id, assigned_to)
);

DROP POLICY IF EXISTS contacts_select ON contacts;
CREATE POLICY contacts_select ON contacts FOR SELECT USING (
  is_account_member(account_id) AND can_see_contact(account_id, id, user_id)
);

DROP POLICY IF EXISTS messages_select ON messages;
CREATE POLICY messages_select ON messages FOR SELECT USING (
  EXISTS (
    SELECT 1 FROM conversations c
    WHERE c.id = messages.conversation_id
      AND is_account_member(c.account_id)
      AND can_see_conversation(c.account_id, c.assigned_agent_id)
  )
);

-- ---- atribuição: agente só a si mesmo --------------------------
CREATE OR REPLACE FUNCTION is_account_admin_or_service(target_account_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT auth.uid() IS NULL OR is_account_member(target_account_id, 'admin')
$$;
ALTER FUNCTION is_account_admin_or_service(UUID) OWNER TO postgres;
GRANT EXECUTE ON FUNCTION is_account_admin_or_service(UUID) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION guard_conversation_assignment()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.assigned_agent_id IS NOT DISTINCT FROM OLD.assigned_agent_id THEN
    RETURN NEW;
  END IF;
  IF is_account_admin_or_service(NEW.account_id) THEN
    RETURN NEW;
  END IF;
  -- Agente: pode pegar para si (de ninguém) ou largar a própria.
  IF (NEW.assigned_agent_id = auth.uid() AND OLD.assigned_agent_id IS NULL)
     OR (NEW.assigned_agent_id IS NULL AND OLD.assigned_agent_id = auth.uid()) THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'Somente o gerente pode atribuir conversas a outros agentes'
    USING ERRCODE = '42501';
END;
$$;
ALTER FUNCTION guard_conversation_assignment() OWNER TO postgres;

DROP TRIGGER IF EXISTS guard_conversation_assignment ON conversations;
CREATE TRIGGER guard_conversation_assignment
  BEFORE UPDATE OF assigned_agent_id ON conversations
  FOR EACH ROW EXECUTE FUNCTION guard_conversation_assignment();

CREATE OR REPLACE FUNCTION guard_deal_assignment()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  me_profile UUID;
  old_assignee UUID := CASE WHEN TG_OP = 'UPDATE' THEN OLD.assigned_to ELSE NULL END;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.assigned_to IS NOT DISTINCT FROM OLD.assigned_to THEN
    RETURN NEW;
  END IF;
  IF is_account_admin_or_service(NEW.account_id) THEN
    RETURN NEW;
  END IF;
  SELECT id INTO me_profile FROM profiles WHERE user_id = auth.uid() LIMIT 1;
  IF NEW.assigned_to IS NULL AND (old_assignee IS NULL OR old_assignee = me_profile) THEN
    RETURN NEW;
  END IF;
  IF NEW.assigned_to = me_profile AND old_assignee IS NULL THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'Somente o gerente pode definir outro vendedor no card'
    USING ERRCODE = '42501';
END;
$$;
ALTER FUNCTION guard_deal_assignment() OWNER TO postgres;

DROP TRIGGER IF EXISTS guard_deal_assignment ON deals;
CREATE TRIGGER guard_deal_assignment
  BEFORE INSERT OR UPDATE OF assigned_to ON deals
  FOR EACH ROW EXECUTE FUNCTION guard_deal_assignment();
