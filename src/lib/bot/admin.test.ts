import { describe, expect, it } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { resolveTarget } from './admin'

type Rows = {
  quoted?: { conversation_id: string } | null
  waiting?: { id: string }[]
  lastAlert?: { conversation_id: string; created_at: string }[]
  conv?: { human_last_reply_at: string | null } | null
}

function fakeDb(r: Rows): SupabaseClient {
  return {
    from(table: string) {
      const q: Record<string, unknown> = {}
      const chain = () => q
      Object.assign(q, {
        select: chain, eq: chain, not: chain, order: chain,
        limit: async () => {
          if (table === 'conversations') return { data: r.waiting ?? [] }
          return { data: r.lastAlert ?? [] }
        },
        maybeSingle: async () => {
          if (table === 'bot_admin_alerts') return { data: r.quoted ?? null }
          return { data: r.conv ?? null }
        },
      })
      return q
    },
  } as unknown as SupabaseClient
}

const now = new Date('2026-12-19T18:05:40Z')
const ago = (min: number) => new Date(now.getTime() - min * 60_000).toISOString()

describe('resolveTarget (admin relay)', () => {
  it('quoted alert wins', async () => {
    const r = await resolveTarget(fakeDb({ quoted: { conversation_id: 'q' } }), 'a', 'msg', 30, now)
    expect(r).toEqual({ conversationId: 'q', ambiguous: false })
  })
  it('single waiting conversation', async () => {
    const r = await resolveTarget(fakeDb({ waiting: [{ id: 'w' }] }), 'a', null, 30, now)
    expect(r.conversationId).toBe('w')
  })
  it('several waiting → ambiguous', async () => {
    const r = await resolveTarget(fakeDb({ waiting: [{ id: 'w1' }, { id: 'w2' }] }), 'a', null, 30, now)
    expect(r).toEqual({ conversationId: null, ambiguous: true })
  })
  it('live chat inside the window keeps relaying', async () => {
    const r = await resolveTarget(
      fakeDb({ lastAlert: [{ conversation_id: 'c', created_at: ago(240) }], conv: { human_last_reply_at: ago(10) } }),
      'a', null, 30, now,
    )
    expect(r.conversationId).toBe('c')
  })
  it('old alert, no recent reply → nothing is relayed (the bug)', async () => {
    const r = await resolveTarget(
      fakeDb({ lastAlert: [{ conversation_id: 'c', created_at: ago(240) }], conv: { human_last_reply_at: ago(200) } }),
      'a', null, 30, now,
    )
    expect(r).toEqual({ conversationId: null, ambiguous: false })
  })
})
