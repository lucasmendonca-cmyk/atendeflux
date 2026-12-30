import { describe, expect, it } from 'vitest'
import { aggregateByAgent, formatMinutes, scoreWaits, toCsv } from './report'
import type { BusinessCalendar } from './business-time'

const always: BusinessCalendar = {
  timezone: 'UTC',
  holidays: [],
  hours: Object.fromEntries([...Array(7)].map((_, d) => [String(d), [['00:00', '24:00']]])) as BusinessCalendar['hours'],
}
const t = (m: number) => new Date(Date.UTC(2026, 11, 21, 10, m)).toISOString()

describe('report', () => {
  it('aggregates per seller', () => {
    const scored = scoreWaits(
      [
        { id: '1', agent_id: 'a', reason: 'customer', started_at: t(0), answered_at: t(5) },
        { id: '2', agent_id: 'a', reason: 'customer', started_at: t(0), answered_at: t(30) },
        { id: '3', agent_id: 'b', reason: 'assigned', started_at: t(0), answered_at: null },
      ],
      always,
      15,
      new Date(t(20)),
    )
    const [a, b] = aggregateByAgent(scored)
    expect(a.agentId).toBe('a')
    expect(a.answered).toBe(2)
    expect(a.medianSeconds).toBe(1050)
    expect(a.onTimePct).toBe(50)
    expect(b.openNow).toBe(1)
    expect(b.lateNow).toBe(1)
    expect(b.onTimePct).toBeNull()
  })
  it('formats minutes', () => {
    expect(formatMinutes(90 * 60)).toBe('1h30')
    expect(formatMinutes(300)).toBe('5 min')
    expect(formatMinutes(null)).toBe('—')
  })
  it('csv escapes', () => {
    expect(toCsv(['a'], [['x;y']])).toBe('a\n"x;y"')
  })
})
