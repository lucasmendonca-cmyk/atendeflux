import {
  AiError,
  type AiConfig,
  type AiUsage,
  type ChatMessage,
  type GenerateResult,
} from './types'
import {
  HANDOFF_SENTINEL,
  PRIMARY_TIMEOUT_WITH_FALLBACK_MS,
  aiRequestTimeoutMs,
} from './defaults'
import { generateOpenAi } from './providers/openai'
import { generateOpenAiCompatible } from './providers/openai-compatible'
import { generateAnthropic } from './providers/anthropic'
import { getT } from '@/lib/i18n/translate'

const t = getT('LibErrors')

/** Secondary OpenAI-compatible provider (e.g. a local Ollama) used when
 *  the primary call fails. */
export interface FallbackProvider {
  baseUrl: string
  model: string
  apiKey: string | null
}

export interface GenerateArgs {
  /** Optional secondary provider tried when the primary throws. */
  fallback?: FallbackProvider | null
  config: AiConfig
  /** Fully-built system prompt (see `buildSystemPrompt`). */
  systemPrompt: string
  /** Recent conversation turns, oldest first. */
  messages: ChatMessage[]
}

/**
 * Generate the next reply from the account's configured provider.
 * Dispatches to the right adapter, then parses the handoff sentinel out
 * of the raw text. Throws `AiError` on any provider/network failure.
 *
 * With a `fallback`, any primary failure (error, timeout, or an answer
 * with nothing left to send) moves on to the secondary; it only throws
 * when both fail.
 */
export async function generateReply(args: GenerateArgs): Promise<GenerateResult> {
  const { config, systemPrompt, messages } = args
  const timeoutMs = aiRequestTimeoutMs()
  const providerArgs = {
    apiKey: config.apiKey,
    model: config.model,
    systemPrompt,
    messages,
    timeoutMs,
    baseUrl: config.baseUrl,
  }

  const { fallback } = args
  if (!fallback) {
    const result = await callPrimary(config, providerArgs)
    return requireContent(parseGeneration(result.text, result.usage), config.model)
  }

  let primaryError: string
  try {
    const result = await callPrimary(config, {
      ...providerArgs,
      timeoutMs: Math.min(timeoutMs, PRIMARY_TIMEOUT_WITH_FALLBACK_MS),
    })
    return requireContent(parseGeneration(result.text, result.usage), config.model)
  } catch (err) {
    primaryError = err instanceof Error ? err.message : String(err)
    console.warn('[ai] primary provider failed, using fallback:', primaryError)
  }

  const result = await generateOpenAiCompatible({
    ...providerArgs,
    apiKey: fallback.apiKey ?? 'ollama',
    model: fallback.model,
    baseUrl: fallback.baseUrl,
  })
  return {
    ...requireContent(parseGeneration(result.text, result.usage), fallback.model),
    fallbackModel: fallback.model,
    primaryError,
  }
}

/** A reply that was only a <think> block leaves nothing to send: count
 *  it as a failure instead of an answer. */
function requireContent(result: GenerateResult, model: string): GenerateResult {
  if (result.text || result.handoff) return result
  throw new AiError(t('ai.emptyResponse', { provider: model }), {
    code: 'empty_response',
  })
}

async function callPrimary(
  config: AiConfig,
  providerArgs: Parameters<typeof generateOpenAi>[0],
): Promise<{ text: string; usage: AiUsage | null }> {
  let result: { text: string; usage: AiUsage | null }
  switch (config.provider) {
    case 'openai':
      result = await generateOpenAi(providerArgs)
      break
    case 'openai_compatible':
      result = await generateOpenAiCompatible(providerArgs)
      break
    case 'anthropic':
      result = await generateAnthropic(providerArgs)
      break
    default:
      throw new AiError(`Unsupported AI provider: ${config.provider}`, {
        code: 'unsupported_provider',
        status: 400,
      })
  }
  return result
}

/**
 * Split the raw model output into `{ text, handoff, usage }`. The
 * sentinel can appear alone or trailing a partial reply; either way we
 * treat the turn as a handoff and strip the marker from any remaining
 * text. `usage` is passed straight through (null when the provider
 * didn't report it).
 */
export function parseGeneration(
  raw: string,
  usage: AiUsage | null = null,
): GenerateResult {
  // Reasoning models served by Ollama (e.g. nemotron, qwen3, deepseek-r1)
  // may prepend a <think>…</think> block — never send that to a customer.
  raw = raw.replace(/<think>[\s\S]*?<\/think>/gi, '').replace(/^[\s\S]*<\/think>/i, '')
  const handoff = raw.includes(HANDOFF_SENTINEL)
  const text = raw.split(HANDOFF_SENTINEL).join('').trim()
  return { text, handoff, usage }
}
