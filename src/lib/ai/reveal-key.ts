import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit'
import { decrypt } from '@/lib/whatsapp/encryption'
import { getT } from '@/lib/i18n/translate'

const t = getT('Api')

const STORED_KEY = {
  primary: { table: 'ai_configs', column: 'api_key' },
  fallback: { table: 'bot_settings', column: 'fallback_api_key' },
} as const

/**
 * The eye button on an AI key: returns the stored key in clear text.
 * Nothing else does, so it is limited to the owner, runs only on click
 * (its routes are POST, never prefetched) and is never cached.
 */
export async function revealStoredAiKey(which: keyof typeof STORED_KEY): Promise<Response> {
  const { table, column } = STORED_KEY[which]
  try {
    const { supabase, accountId, userId } = await requireRole('owner')
    const limit = checkRateLimit(`ai-key-reveal:${userId}`, RATE_LIMITS.adminAction)
    if (!limit.success) return rateLimitResponse(limit)

    const { data, error } = await supabase
      .from(table)
      .select(column)
      .eq('account_id', accountId)
      .maybeSingle()
    if (error) {
      console.error(`[ai/reveal-key] ${which} fetch error:`, error)
      return NextResponse.json({ error: t('ai.loadConfigFailed') }, { status: 500 })
    }
    const stored = (data as Record<string, string | null> | null)?.[column]
    if (!stored) return NextResponse.json({ error: t('ai.enterApiKey') }, { status: 404 })

    let key: string
    try {
      key = decrypt(stored)
    } catch {
      return NextResponse.json({ error: t('ai.storedKeyReenter') }, { status: 400 })
    }
    return NextResponse.json({ key }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (err) {
    return toErrorResponse(err)
  }
}
