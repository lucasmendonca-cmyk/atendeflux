/** Origem do lead (migration 080): utilidades sem dependência de banco. */

export interface LeadSource {
  id: string
  name: string
  code: string | null
  position: number
}

/** Só dígitos; aceita "+55 (31) 9…". */
export function cleanPhone(raw: string | null | undefined): string {
  return (raw ?? '').replace(/\D/g, '')
}

/** Link wa.me com o texto pronto do canal. */
export function leadLink(phone: string | null | undefined, code: string | null | undefined): string | null {
  const p = cleanPhone(phone)
  if (p.length < 10) return null
  const text = (code ?? '').trim()
  return text ? `https://wa.me/${p}?text=${encodeURIComponent(text)}` : `https://wa.me/${p}`
}

/** Mesma normalização da função lead_norm() do banco. */
export function leadNorm(t: string): string {
  return t
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
}

/** Origem reconhecida num texto (o código mais longo vence). */
export function matchLeadSource(text: string, sources: LeadSource[]): LeadSource | null {
  const t = leadNorm(text)
  const hits = sources.filter((s) => s.code && t.includes(leadNorm(s.code.trim())))
  hits.sort((a, b) => (b.code!.length - a.code!.length) || a.position - b.position)
  return hits[0] ?? null
}

export const NO_SOURCE = '__none'
