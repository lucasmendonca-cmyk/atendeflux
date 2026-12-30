-- 080: origem do lead.
--
--   lead_sources          canais cadastrados (Site, Instagram, Google…), cada
--                         um com um texto-código para o link do WhatsApp.
--   contacts.lead_source_id / lead_source_auto
--                         origem do contato; "auto" quando o CRM reconheceu
--                         o código na 1ª mensagem do cliente. Editável à mão.
--   accounts.lead_link_phone
--                         número do CRM usado para montar os links wa.me.

CREATE TABLE IF NOT EXISTS lead_sources (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 60),
  -- Texto que vai pronto no link; reconhecido sem diferenciar maiúsculas/acentos.
  code TEXT CHECK (code IS NULL OR length(btrim(code)) BETWEEN 3 AND 200),
  position INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_lead_sources_account ON lead_sources(account_id, position);
CREATE UNIQUE INDEX IF NOT EXISTS uq_lead_sources_name
  ON lead_sources(account_id, lower(btrim(name)));

ALTER TABLE lead_sources ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS lead_sources_select ON lead_sources;
CREATE POLICY lead_sources_select ON lead_sources FOR SELECT
  USING (is_account_member(account_id));
DROP POLICY IF EXISTS lead_sources_write ON lead_sources;
CREATE POLICY lead_sources_write ON lead_sources FOR ALL
  USING (is_account_member(account_id, 'admin'::account_role_enum))
  WITH CHECK (is_account_member(account_id, 'admin'::account_role_enum));
GRANT SELECT, INSERT, UPDATE, DELETE ON lead_sources TO authenticated;
GRANT ALL ON lead_sources TO service_role;

ALTER TABLE contacts
  ADD COLUMN IF NOT EXISTS lead_source_id UUID REFERENCES lead_sources(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS lead_source_auto BOOLEAN NOT NULL DEFAULT FALSE;
CREATE INDEX IF NOT EXISTS idx_contacts_lead_source ON contacts(account_id, lead_source_id)
  WHERE lead_source_id IS NOT NULL;

ALTER TABLE accounts ADD COLUMN IF NOT EXISTS lead_link_phone TEXT;

-- Normaliza para comparar: minúsculas, sem acento, espaços simples.
CREATE OR REPLACE FUNCTION lead_norm(t TEXT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT regexp_replace(
    translate(lower(coalesce(t, '')),
      'áàâãäéèêëíìîïóòôõöúùûüçñ',
      'aaaaaeeeeiiiiooooouuuucn'),
    '\s+', ' ', 'g')
$$;

-- 1ª mensagem do cliente: se contiver o código de uma origem, marca o contato.
CREATE OR REPLACE FUNCTION detect_lead_source()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_contact UUID;
  v_account UUID;
  v_source UUID;
  v_text TEXT;
BEGIN
  IF NEW.sender_type <> 'customer' OR coalesce(NEW.content_text, '') = '' THEN
    RETURN NEW;
  END IF;
  SELECT c.contact_id, c.account_id INTO v_contact, v_account
    FROM conversations c WHERE c.id = NEW.conversation_id;
  IF v_contact IS NULL THEN RETURN NEW; END IF;
  IF EXISTS (SELECT 1 FROM contacts WHERE id = v_contact AND lead_source_id IS NOT NULL) THEN
    RETURN NEW;
  END IF;
  -- Só a primeira mensagem do cliente (em qualquer conversa do contato).
  IF EXISTS (
    SELECT 1 FROM messages m JOIN conversations c ON c.id = m.conversation_id
     WHERE c.contact_id = v_contact AND m.sender_type = 'customer' AND m.id <> NEW.id
     LIMIT 1
  ) THEN
    RETURN NEW;
  END IF;
  v_text := lead_norm(NEW.content_text);
  SELECT s.id INTO v_source
    FROM lead_sources s
   WHERE s.account_id = v_account
     AND s.code IS NOT NULL
     AND position(lead_norm(btrim(s.code)) IN v_text) > 0
   ORDER BY length(s.code) DESC, s.position
   LIMIT 1;
  IF v_source IS NOT NULL THEN
    UPDATE contacts SET lead_source_id = v_source, lead_source_auto = TRUE
     WHERE id = v_contact AND lead_source_id IS NULL;
  END IF;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'detect_lead_source: %', SQLERRM;
  RETURN NEW;
END;
$$;
ALTER FUNCTION detect_lead_source() OWNER TO postgres;

DROP TRIGGER IF EXISTS detect_lead_source ON messages;
CREATE TRIGGER detect_lead_source
  AFTER INSERT ON messages
  FOR EACH ROW EXECUTE FUNCTION detect_lead_source();

-- Origens iniciais (só se a conta ainda não tem nenhuma).
INSERT INTO lead_sources(account_id, name, code, position)
SELECT a.id, v.name, v.code, v.pos
  FROM accounts a
 CROSS JOIN (VALUES
   ('Site', 'Olá! Vim pelo site', 1),
   ('Instagram', 'Olá! Vim pelo Instagram', 2),
   ('Google', 'Olá! Vim pelo Google', 3),
   ('Facebook', 'Olá! Vim pelo Facebook', 4),
   ('Indicação', NULL, 5)
 ) AS v(name, code, pos)
 WHERE NOT EXISTS (SELECT 1 FROM lead_sources s WHERE s.account_id = a.id);
