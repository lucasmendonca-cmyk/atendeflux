import { describe, expect, it } from 'vitest'
import { aggregateBySource } from './report'

describe('aggregateBySource', () => {
  it('counts leads, cards, won value and conversion per source', () => {
    const r = aggregateBySource(
      [
        { id: 'a', lead_source_id: 'site' },
        { id: 'b', lead_source_id: 'site' },
        { id: 'c', lead_source_id: null },
      ],
      [
        { contact_id: 'a', status: 'won', value: '100.50' },
        { contact_id: 'a', status: 'won', value: 50 },
        { contact_id: 'b', status: 'lost', value: 10 },
        { contact_id: 'zz', status: 'won', value: 999 },
      ],
    )
    const site = r.find((x) => x.sourceId === 'site')!
    expect(site).toMatchObject({ leads: 2, cards: 3, won: 2, lost: 1, wonValue: 150.5, conversionPct: 50 })
    expect(r.find((x) => x.sourceId === null)).toMatchObject({ leads: 1, cards: 0, conversionPct: 0 })
  })
})
