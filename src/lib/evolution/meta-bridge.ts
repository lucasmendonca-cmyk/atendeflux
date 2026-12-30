/**
 * Translate a Meta Cloud API `/messages` request body into the matching
 * Evolution API call. This is the single outbound seam: every sender in
 * the app (inbox, flows, automations, broadcasts, AI) builds a Meta body
 * and hands it to `postToMessagesEndpoint`, which routes here when
 * `WHATSAPP_PROVIDER=evolution`.
 */
import {
  evoReadAndTyping,
  evoSendMedia,
  evoSendReaction,
  evoSendText,
} from './client'

type MetaBody = Record<string, unknown>

interface InteractiveButtonPayload {
  reply?: { id?: string; title?: string }
}
interface InteractiveListRowPayload {
  id?: string
  title?: string
  description?: string
}
interface InteractivePayload {
  type?: string
  header?: { type?: string; text?: string }
  body?: { text?: string }
  footer?: { text?: string }
  action?: {
    buttons?: InteractiveButtonPayload[]
    button?: string
    sections?: { title?: string; rows?: InteractiveListRowPayload[] }[]
  }
}

/** Buttons and lists are unreliable on WhatsApp Web clients, so they go
 *  out as a numbered text menu. Exported for tests. */
export function interactiveToText(payload: InteractivePayload): string {
  const lines: string[] = []
  if (payload.header?.text) lines.push(`*${payload.header.text}*`)
  if (payload.body?.text) lines.push(payload.body.text)
  const options: string[] = []
  for (const b of payload.action?.buttons ?? []) {
    if (b.reply?.title) options.push(b.reply.title)
  }
  for (const s of payload.action?.sections ?? []) {
    for (const r of s.rows ?? []) {
      if (r.title) options.push(r.description ? `${r.title} — ${r.description}` : r.title)
    }
  }
  if (options.length) {
    lines.push('')
    options.forEach((o, i) => lines.push(`${i + 1}. ${o}`))
  }
  if (payload.footer?.text) {
    lines.push('')
    lines.push(`_${payload.footer.text}_`)
  }
  return lines.join('\n').trim()
}

export async function evolutionPostMeta(
  body: MetaBody,
): Promise<{ messages?: { id: string }[]; success?: boolean }> {
  // Read receipt + typing indicator.
  if (body.status === 'read' && typeof body.message_id === 'string') {
    await evoReadAndTyping(body.message_id)
    return { success: true }
  }

  const to = typeof body.to === 'string' ? body.to : null
  if (!to) {
    throw new Error('Evolution: destinatário sem número de telefone (usuário só com username não é suportado).')
  }
  const type = String(body.type ?? '')
  const payload = (body[type] ?? {}) as Record<string, unknown>
  const contextMessageId = (body.context as { message_id?: string } | undefined)?.message_id

  let id: string
  switch (type) {
    case 'text':
      id = await evoSendText({ to, text: String(payload.body ?? ''), contextMessageId })
      break
    case 'image':
    case 'video':
    case 'document':
    case 'audio':
      id = await evoSendMedia({
        to,
        kind: type,
        link: String(payload.link ?? ''),
        caption: typeof payload.caption === 'string' ? payload.caption : undefined,
        filename: typeof payload.filename === 'string' ? payload.filename : undefined,
        contextMessageId,
      })
      break
    case 'reaction':
      id = await evoSendReaction({
        to,
        targetMessageId: String(payload.message_id ?? ''),
        emoji: String(payload.emoji ?? ''),
      })
      break
    case 'interactive':
      id = await evoSendText({
        to,
        text: interactiveToText(payload as InteractivePayload),
        contextMessageId,
      })
      break
    case 'template':
      throw new Error(
        'Templates aprovados pela Meta não existem na conexão por QR (Evolution). Envie uma mensagem de texto normal.',
      )
    default:
      throw new Error(`Evolution: tipo de mensagem não suportado: ${type}`)
  }
  return { messages: [{ id }] }
}
