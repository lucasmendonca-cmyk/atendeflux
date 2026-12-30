import { describe, expect, it } from 'vitest'
import { buildReminderText } from './reminders'

describe('buildReminderText', () => {
  it('has note, client, wa.me and link on separate lines', () => {
    const text = buildReminderText({
      note: 'Retornar documentação',
      contactName: 'Maria',
      phone: '5531999999999',
      remindAt: '2026-12-20T13:00:00Z',
      link: 'https://crm.example/inbox?c=1',
    })
    const lines = text.split('\n')
    expect(lines[0]).toMatch(/^⏰ Lembrete \(20\/12.*10:00\): Retornar documentação$/)
    expect(lines[1]).toBe('Cliente: Maria')
    expect(lines[2]).toBe('wa.me/5531999999999')
    expect(lines[3]).toBe('https://crm.example/inbox?c=1')
  })

  it('omits phone and link when missing', () => {
    const text = buildReminderText({ note: 'x', contactName: 'Y', phone: '', remindAt: '2026-12-20T13:00:00Z' })
    expect(text.split('\n')).toHaveLength(2)
  })
})
