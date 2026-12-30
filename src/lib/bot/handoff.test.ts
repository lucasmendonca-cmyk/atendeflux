import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'

const h = vi.hoisted(() => ({ toAdmin: vi.fn(), toCustomer: vi.fn() }))
vi.mock('@/lib/evolution/client', () => ({
  evoSendText: h.toAdmin,
  isEvolutionMode: () => true,
  digitsOnly: (v: string) => v.replace(/\D/g, ''),
}))
vi.mock('@/lib/flows/meta-send', () => ({ engineSendText: h.toCustomer }))
vi.mock('./admin-ref', () => ({ assignAdminRef: vi.fn(), readAdminRef: async () => 3 }))

import { requestHuman } from './handoff'
import { BOT_SETTINGS_DEFAULTS } from './settings'

let requestedAt: string | null
let updates: Record<string, unknown>[]

const db = {
  from: (table: string) => {
    const chain = {
      select: () => chain,
      eq: () => chain,
      order: () => chain,
      limit: async () => ({ data: [{ content_text: 'Tem vaga?' }] }),
      insert: async () => ({ error: null }),
      update: (payload: Record<string, unknown>) => {
        updates.push(payload)
        return chain
      },
      maybeSingle: async () => ({
        data:
          table === 'contacts'
            ? { name: 'Ana', phone: '5531999' }
            : { id: 'c1', account_id: 'a1', contact_id: 'k1', human_requested_at: requestedAt },
      }),
    }
    return chain
  },
} as unknown as SupabaseClient

const run = (reason?: 'ai_down') =>
  requestHuman({
    db,
    accountId: 'a1',
    userId: 'u1',
    conversationId: 'c1',
    contactId: 'k1',
    settings: { ...BOT_SETTINGS_DEFAULTS, adminPhone: '5531888' },
    reason,
  })

beforeEach(() => {
  requestedAt = null
  updates = []
  h.toAdmin.mockReset().mockResolvedValue('m1')
  h.toCustomer.mockReset().mockResolvedValue({})
})

describe('requestHuman', () => {
  it('uses the configured alert when the customer asked for a person', async () => {
    await run()
    expect(h.toAdmin.mock.calls[0][0].text).toContain('Ana quer falar com um humano')
  })

  // The second case is a thread already handed back with #bot.
  it.each([null, '2026-12-26T00:00:00Z'])(
    'tells customer and owner and pauses the bot when the AI is down (requested: %s)',
    async (at) => {
      requestedAt = at
      await run('ai_down')
      expect(h.toCustomer.mock.calls[0][0].text).toBe(BOT_SETTINGS_DEFAULTS.handoffCustomerMessage)
      expect(h.toAdmin.mock.calls[0][0].text).toContain('#3 · ⚠️ IA fora do ar: Ana está esperando resposta')
      expect(updates[0]).toMatchObject({ ai_autoreply_disabled: true })
    },
  )
})
