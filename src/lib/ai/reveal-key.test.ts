import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  role: 'owner',
  rows: {} as Record<string, Record<string, string | null> | null>,
}))

vi.mock('@/lib/auth/account', () => ({
  requireRole: async (min: string) => {
    if (h.role !== min) throw new Error('forbidden')
    return {
      accountId: 'a1',
      userId: 'u1',
      supabase: {
        from: (table: string) => ({
          select: () => ({
            eq: () => ({ maybeSingle: async () => ({ data: h.rows[table], error: null }) }),
          }),
        }),
      },
    }
  },
  toErrorResponse: () => Response.json({ error: 'forbidden' }, { status: 403 }),
}))
vi.mock('@/lib/whatsapp/encryption', () => ({ decrypt: (v: string) => `plain:${v}` }))

import { POST as primary } from '@/app/api/ai/config/key/route'
import { POST as fallback } from '@/app/api/ai/fallback/key/route'

beforeEach(() => {
  h.role = 'owner'
  h.rows = { ai_configs: { api_key: 'one' }, bot_settings: { fallback_api_key: 'two' } }
})

describe.each([
  ['primary', primary, 'plain:one'],
  ['fallback', fallback, 'plain:two'],
] as const)('reveal the %s AI key', (_name, POST, expected) => {
  it('shows the owner the stored key, uncached', async () => {
    const res = await POST()
    expect(await res.json()).toEqual({ key: expected })
    expect(res.headers.get('Cache-Control')).toBe('no-store')
  })

  it('refuses an admin', async () => {
    h.role = 'admin'
    const res = await POST()
    expect(res.status).toBe(403)
    expect(await res.text()).not.toContain('plain:')
  })

  it('answers 404 when no key is stored', async () => {
    h.rows = { ai_configs: null, bot_settings: { fallback_api_key: null } }
    expect((await POST()).status).toBe(404)
  })
})
