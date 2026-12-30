/**
 * Secondary AI: takes over when the primary fails (see `generateReply`).
 * Stored in bot_settings (migration 071), always OpenAI-compatible.
 *   GET    → current setup, key masked
 *   PUT    → save (admin)
 *   DELETE → remove (admin)
 */
import { NextResponse } from 'next/server'
import { getCurrentAccount, requireRole, toErrorResponse } from '@/lib/auth/account'
import { encrypt } from '@/lib/whatsapp/encryption'
import { normalizeOpenAiCompatibleBaseUrl } from '@/lib/ai/providers/openai-compatible'
import { canReuseStoredAiKey } from '@/lib/ai/stored-key'
import { AiError } from '@/lib/ai/types'

function text(v: unknown, max: number): string {
  return typeof v === 'string' ? v.trim().slice(0, max) : ''
}

export async function GET() {
  try {
    const { supabase, accountId } = await getCurrentAccount()
    const { data, error } = await supabase
      .from('bot_settings')
      .select('fallback_enabled, fallback_base_url, fallback_model, fallback_api_key')
      .eq('account_id', accountId)
      .maybeSingle()
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({
      configured: Boolean(data?.fallback_base_url && data?.fallback_model),
      enabled: data?.fallback_enabled === true,
      base_url: data?.fallback_base_url ?? '',
      model: data?.fallback_model ?? '',
      has_key: Boolean(data?.fallback_api_key),
    })
  } catch (err) {
    return toErrorResponse(err)
  }
}

export async function PUT(request: Request) {
  try {
    const { supabase, accountId } = await requireRole('admin')
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
    const baseUrl = text(body?.base_url, 500)
    const model = text(body?.model, 200)
    if (!baseUrl || !model) {
      return NextResponse.json({ error: 'Preencha a URL e o modelo da IA secundária.' }, { status: 400 })
    }
    try {
      normalizeOpenAiCompatibleBaseUrl(baseUrl)
    } catch (err) {
      if (err instanceof AiError) return NextResponse.json({ error: err.message }, { status: 400 })
      throw err
    }

    const { data: stored, error: loadError } = await supabase
      .from('bot_settings')
      .select('fallback_base_url')
      .eq('account_id', accountId)
      .maybeSingle()
    if (loadError) return NextResponse.json({ error: loadError.message }, { status: 500 })

    const row: Record<string, unknown> = {
      account_id: accountId,
      fallback_enabled: body?.enabled === true,
      fallback_base_url: baseUrl,
      fallback_model: model,
      updated_at: new Date().toISOString(),
    }
    // Key: string → replace, "" → clear, absent → keep. A stored key is
    // never carried over to a different endpoint.
    if (typeof body?.api_key === 'string') {
      row.fallback_api_key = body.api_key.trim() ? encrypt(body.api_key.trim()) : null
    } else if (
      !canReuseStoredAiKey(
        { provider: 'openai_compatible', base_url: stored?.fallback_base_url ?? null },
        'openai_compatible',
        baseUrl,
      )
    ) {
      row.fallback_api_key = null
    }

    const { error } = await supabase.from('bot_settings').upsert(row, { onConflict: 'account_id' })
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({ ok: true })
  } catch (err) {
    return toErrorResponse(err)
  }
}

export async function DELETE() {
  try {
    const { supabase, accountId } = await requireRole('admin')
    const { error } = await supabase
      .from('bot_settings')
      .update({
        fallback_enabled: false,
        fallback_base_url: null,
        fallback_model: null,
        fallback_api_key: null,
        updated_at: new Date().toISOString(),
      })
      .eq('account_id', accountId)
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({ ok: true })
  } catch (err) {
    return toErrorResponse(err)
  }
}
