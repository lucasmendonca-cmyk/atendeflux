/** Company details printed in the report header (migration 081). */
export const COMPANY_FIELDS = {
  company_document: { label: "CNPJ", max: 30 },
  company_phone: { label: "Telefone", max: 40 },
  company_address: { label: "Endereço", max: 200 },
} as const;

export type CompanyField = keyof typeof COMPANY_FIELDS;
export const COMPANY_FIELD_NAMES = Object.keys(COMPANY_FIELDS) as CompanyField[];
