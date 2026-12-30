/** Relatório de origem dos leads (migration 080). Funções puras. */

export interface ContactRow {
  id: string
  lead_source_id: string | null
}
export interface DealRow {
  contact_id: string | null
  status: string | null
  value: number | string | null
}
export interface SourceStats {
  sourceId: string | null
  leads: number
  cards: number
  won: number
  lost: number
  wonValue: number
  /** % dos leads que viraram card ganho. */
  conversionPct: number | null
}

export function aggregateBySource(contacts: ContactRow[], deals: DealRow[]): SourceStats[] {
  const srcOf = new Map(contacts.map((c) => [c.id, c.lead_source_id]))
  const by = new Map<string | null, SourceStats>()
  const get = (id: string | null) => {
    let s = by.get(id)
    if (!s) {
      s = { sourceId: id, leads: 0, cards: 0, won: 0, lost: 0, wonValue: 0, conversionPct: null }
      by.set(id, s)
    }
    return s
  }
  for (const c of contacts) get(c.lead_source_id).leads++
  const wonContacts = new Map<string | null, Set<string>>()
  for (const d of deals) {
    if (!d.contact_id || !srcOf.has(d.contact_id)) continue
    const sid = srcOf.get(d.contact_id) ?? null
    const s = get(sid)
    s.cards++
    if (d.status === 'won') {
      s.won++
      s.wonValue += Number(d.value) || 0
      const set = wonContacts.get(sid) ?? new Set<string>()
      set.add(d.contact_id)
      wonContacts.set(sid, set)
    } else if (d.status === 'lost') s.lost++
  }
  for (const s of by.values()) {
    const wonLeads = wonContacts.get(s.sourceId)?.size ?? 0
    s.conversionPct = s.leads ? Math.round((wonLeads / s.leads) * 100) : null
  }
  return [...by.values()].sort((a, b) => b.leads - a.leads)
}
