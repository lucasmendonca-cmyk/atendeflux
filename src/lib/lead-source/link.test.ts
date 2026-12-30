import { describe, expect, it } from 'vitest'
import { leadLink, matchLeadSource, type LeadSource } from './link'

const S: LeadSource[] = [
  { id: 'site', name: 'Site', code: 'Olá! Vim pelo site', position: 1 },
  { id: 'ig', name: 'Instagram', code: 'Olá! Vim pelo Instagram', position: 2 },
  { id: 'ind', name: 'Indicação', code: null, position: 5 },
]

describe('leadLink', () => {
  it('builds wa.me with the encoded text', () => {
    expect(leadLink('+55 (31) 99999-8888', 'Olá! Vim pelo site')).toBe(
      'https://wa.me/5531999998888?text=Ol%C3%A1!%20Vim%20pelo%20site',
    )
  })
  it('needs a full phone', () => {
    expect(leadLink('9999', 'x')).toBeNull()
  })
})

describe('matchLeadSource', () => {
  it('ignores case, accents and extra spaces', () => {
    expect(matchLeadSource('ola!  vim pelo INSTAGRAM, preço?', S)?.id).toBe('ig')
  })
  it('no match', () => {
    expect(matchLeadSource('bom dia', S)).toBeNull()
  })
})
