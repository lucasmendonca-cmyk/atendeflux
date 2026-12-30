import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit'
import { decrypt } from '@/lib/whatsapp/encryption'
import { validateAiCredentials } from '@/lib/ai/validate'
import { canReuseStoredAiKey } from '@/lib/ai/stored-key'
import { AiError } from '@/lib/ai/types'

/**
 * POST /api/ai/fallback/test  (admin+)
 *
 * "Testar" on the secondary AI: one generation with the
 * saved prompt, nothing stored. When
 * `api_key` is absent the stored key is used, but only for the endpoint
 * it was saved with. A key is optional (Ollama doesn't need one).
 */
export async function POST(request: Request) {
  try {
    const { supabase, accountId, userId } = await requireRole('admin')
    const limit = checkRateLimit(`ai-test:${userId}`, RATE_LIMITS.adminAction)
    if (!limit.success) return rateLimitResponse(limit)

    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
    const baseUrl = typeof body?.base_url === 'string' ? body.base_url.trim() : ''
    const model = typeof body?.model === 'string' ? body.model.trim() : ''
    if (!baseUrl || !model) {
      return NextResponse.json({ error: 'Preencha a URL e o modelo da IA secundária.' }, { status: 400 })
    }

    let apiKey = typeof body?.api_key === 'string' ? body.api_key.trim() : ''
    if (typeof body?.api_key !== 'string') {
      const { data } = await supabase
        .from('bot_settings')
        .select('fallback_base_url, fallback_api_key')
        .eq('account_id', accountId)
        .maybeSingle()
      if (
        data?.fallback_api_key &&
        canReuseStoredAiKey(
          { provider: 'openai_compatible', base_url: data.fallback_base_url },
          'openai_compatible',
          baseUrl,
        )
      ) {
        try {
          apiKey = decrypt(data.fallback_api_key)
        } catch {
          return NextResponse.json(
            { error: 'A chave salva não pôde ser lida. Cole a chave de novo.' },
            { status: 400 },
          )
        }
      }
    }

    const { data: primary } = await supabase
      .from('ai_configs')
      .select('system_prompt')
      .eq('account_id', accountId)
      .maybeSingle()

    try {
      await validateAiCredentials({
        provider: 'openai_compatible',
        model,
        apiKey: apiKey || 'ollama',
        baseUrl,
        systemPrompt: primary?.system_prompt ?? null,
        isActive: true,
        autoReplyEnabled: false,
        autoReplyMaxPerConversation: 0,
        handoffAgentId: null,
        embeddingsApiKey: null,
      })
    } catch (err) {
      if (err instanceof AiError) {
        return NextResponse.json({ error: err.message, code: err.code }, { status: 400 })
      }
      throw err
    }
    return NextResponse.json({ ok: true })
  } catch (err) {
    return toErrorResponse(err)
  }
}
