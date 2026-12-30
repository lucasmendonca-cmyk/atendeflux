import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  stored: null as Record<string, unknown> | null,
  saved: null as Record<string, unknown> | null,
  validate: vi.fn(),
}))

vi.mock('@/lib/auth/account', () => {
  const account = async () => ({
    accountId: 'a1',
    userId: 'u1',
    supabase: {
      from: () => ({
        select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: h.stored, error: null }) }) }),
        upsert: async (row: Record<string, unknown>) => {
          h.saved = row
          return { error: null }
        },
      }),
    },
  })
  return {
    getCurrentAccount: account,
    requireRole: account,
    toErrorResponse: () => Response.json({ error: 'error' }, { status: 500 }),
  }
})
vi.mock('@/lib/whatsapp/encryption', () => ({
  encrypt: (v: string) => `enc:${v}`,
  decrypt: (v: string) => v.replace('enc:', ''),
}))
vi.mock('@/lib/ai/validate', () => ({ validateAiCredentials: h.validate }))

import { GET, PUT } from './route'
import { POST } from './test/route'

const request = (body: unknown) => new Request('http://t', { method: 'POST', body: JSON.stringify(body) })
const URL_A = 'https://a.example/v1'

beforeEach(() => {
  h.stored = { fallback_enabled: true, fallback_base_url: URL_A, fallback_model: 'm', fallback_api_key: 'enc:k' }
  h.saved = null
  h.validate.mockReset().mockResolvedValue(undefined)
})

describe('/api/ai/fallback', () => {
  it('never returns the key', async () => {
    const body = await (await GET()).json()
    expect(body).toMatchObject({ configured: true, has_key: true })
    expect(JSON.stringify(body)).not.toContain('enc:')
  })

  it('keeps the stored key when only the model changes', async () => {
    await PUT(request({ enabled: true, base_url: URL_A, model: 'm2' }))
    expect(h.saved).toMatchObject({ fallback_model: 'm2' })
    expect(h.saved).not.toHaveProperty('fallback_api_key')
  })

  it('drops the stored key when the endpoint changes', async () => {
    await PUT(request({ enabled: true, base_url: 'https://b.example/v1', model: 'm' }))
    expect(h.saved).toMatchObject({ fallback_api_key: null })
  })

  it('rejects an invalid URL', async () => {
    expect((await PUT(request({ enabled: true, base_url: 'nope', model: 'm' }))).status).toBe(400)
    expect(h.saved).toBeNull()
  })

  it('tests with the stored key only on its own endpoint', async () => {
    await POST(request({ base_url: URL_A, model: 'm' }))
    await POST(request({ base_url: 'https://b.example/v1', model: 'm' }))
    expect(h.validate.mock.calls.map(([c]) => c.apiKey)).toEqual(['k', 'ollama'])
  })
})
