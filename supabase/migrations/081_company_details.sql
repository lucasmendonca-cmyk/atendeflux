-- ============================================================
-- 081 — Company details for the report header
--
--   accounts.company_document — CNPJ/CPF, free text (CNPJ can now be
--                               alphanumeric, so no digit check)
--   accounts.company_phone
--   accounts.company_address
--
-- Edited on Settings → Marca, next to brand_name / brand_logo (072), and
-- printed with them at the top of the PDF reports. Existing RLS on
-- accounts (select = member, update = admin) covers them. Idempotent.
-- ============================================================

ALTER TABLE accounts
  ADD COLUMN IF NOT EXISTS company_document text,
  ADD COLUMN IF NOT EXISTS company_phone text,
  ADD COLUMN IF NOT EXISTS company_address text;

ALTER TABLE accounts DROP CONSTRAINT IF EXISTS accounts_company_details_len;
ALTER TABLE accounts
  ADD CONSTRAINT accounts_company_details_len
  CHECK (
    char_length(coalesce(company_document, '')) <= 30
    AND char_length(coalesce(company_phone, '')) <= 40
    AND char_length(coalesce(company_address, '')) <= 200
  );
