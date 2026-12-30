-- ============================================================
-- 072 — White-label branding per account
--
--   accounts.brand_name  — text shown in the sidebar / login / tab
--   accounts.brand_logo  — logo as a data: URL (png, jpeg, webp, svg),
--                          capped so a row stays small
--
-- Edited on Settings → Marca (admin). The public /api/brand endpoint
-- reads it with the service role so the login page can show it before
-- sign-in. Existing RLS on accounts (select = member, update = admin)
-- already covers both columns. Idempotent.
-- ============================================================

ALTER TABLE accounts
  ADD COLUMN IF NOT EXISTS brand_name text,
  ADD COLUMN IF NOT EXISTS brand_logo text;

ALTER TABLE accounts DROP CONSTRAINT IF EXISTS accounts_brand_name_len;
ALTER TABLE accounts
  ADD CONSTRAINT accounts_brand_name_len
  CHECK (brand_name IS NULL OR char_length(brand_name) BETWEEN 1 AND 60);

ALTER TABLE accounts DROP CONSTRAINT IF EXISTS accounts_brand_logo_format;
ALTER TABLE accounts
  ADD CONSTRAINT accounts_brand_logo_format
  CHECK (
    brand_logo IS NULL OR (
      brand_logo ~ '^data:image/(png|jpeg|webp|svg\+xml);base64,'
      AND char_length(brand_logo) <= 1000000
    )
  );
