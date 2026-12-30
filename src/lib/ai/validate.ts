import { buildSystemPrompt } from './defaults'
import { generateReply } from './generate'
import type { AiConfig } from './types'

/**
 * Auth + "can it really answer" check: one generation with the account's
 * own prompt and a typical customer question. A bare ping isn't enough: a
 * model can say OK and still fail once it has a real prompt to work with.
 * Throws `AiError` on failure (an empty answer included), resolves on
 * success. Used by the "Test" buttons and before persisting a config.
 */
export async function validateAiCredentials(config: AiConfig): Promise<void> {
  await generateReply({
    config,
    systemPrompt: buildSystemPrompt({ userPrompt: config.systemPrompt, mode: 'auto_reply' }),
    messages: [
      { role: 'user', content: 'Olá! Queria saber o que vocês oferecem e como funciona.' },
    ],
  })
}
