import { describe, expect, it } from 'vitest'
import { businessSeconds, normalizeBusinessHours, type BusinessCalendar } from './business-time'

const cal: BusinessCalendar = {
  timezone: 'America/Sao_Paulo',
  holidays: ['2026-12-25'],
  hours: {
    '0': [],
    '1': [['08:00', '12:00'], ['13:00', '18:00']],
    '2': [['08:00', '12:00'], ['13:00', '18:00']],
    '3': [['08:00', '12:00'], ['13:00', '18:00']],
    '4': [['08:00', '12:00'], ['13:00', '18:00']],
    '5': [['08:00', '12:00'], ['13:00', '18:00']],
    '6': [],
  },
}
// São Paulo = UTC-3.
const sp = (s: string) => new Date(`${s}-03:00`)
const min = (a: string, b: string) => businessSeconds(sp(a), sp(b), cal) / 60

describe('businessSeconds', () => {
  it('inside the same interval', () => {
    expect(min('2026-12-21T09:00:00', '2026-12-21T09:20:00')).toBe(20)
  })
  it('skips lunch', () => {
    expect(min('2026-12-21T11:50:00', '2026-12-21T13:10:00')).toBe(20)
  })
  it('message at night counts from next morning', () => {
    expect(min('2026-12-21T22:00:00', '2026-12-22T08:15:00')).toBe(15)
  })
  it('weekend does not count', () => {
    expect(min('2026-12-18T17:50:00', '2026-12-21T08:10:00')).toBe(20)
  })
  it('holiday does not count', () => {
    expect(min('2026-12-24T17:55:00', '2026-12-26T09:00:00')).toBe(5)
  })
  it('end before start is zero', () => {
    expect(min('2026-12-21T10:00:00', '2026-12-21T09:00:00')).toBe(0)
  })
})

describe('normalizeBusinessHours', () => {
  it('accepts valid and sorts', () => {
    expect(normalizeBusinessHours({ '1': [['13:00', '18:00'], ['08:00', '12:00']] })?.['1']).toEqual([
      ['08:00', '12:00'],
      ['13:00', '18:00'],
    ])
  })
  it('rejects overlap and bad times', () => {
    expect(normalizeBusinessHours({ '1': [['08:00', '13:00'], ['12:00', '18:00']] })).toBeNull()
    expect(normalizeBusinessHours({ '1': [['18:00', '08:00']] })).toBeNull()
    expect(normalizeBusinessHours({ '1': [['8h', '18:00']] })).toBeNull()
  })
})

import { brazilNationalHolidays } from './holidays-br'
describe('brazilNationalHolidays', () => {
  it('2027 includes Easter-based dates', () => {
    const h = brazilNationalHolidays(2027)
    expect(h).toContain('2027-03-26') // Sexta-feira Santa
    expect(h).toContain('2027-02-08') // Carnaval (segunda)
    expect(h).toContain('2027-05-27') // Corpus Christi
    expect(h).toContain('2027-12-25')
  })
})
