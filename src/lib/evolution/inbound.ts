/**
 * Pure translation of Evolution API webhook events into the Meta Cloud
 * API webhook shape the existing `/api/whatsapp/webhook` pipeline reads.
 */
import { digitsOnly, jidToPhone } from './client'

export interface EvoKey {
  id?: string
  remoteJid?: string
  remoteJidAlt?: string
  fromMe?: boolean
  participant?: string
  senderPn?: string
}

export interface EvoMessageData {
  key?: EvoKey
  pushName?: string
  message?: Record<string, unknown> | null
  messageType?: string
  messageTimestamp?: number | string | { low?: number }
  senderPn?: string
}

export interface EvoEnvelope {
  event?: string
  instance?: string
  data?: unknown
}

export function normalizeEvent(event: string | undefined): string {
  return (event ?? '').toLowerCase().replace(/_/g, '.')
}

/** Groups, status broadcasts and channels are ignored by the CRM. */
export function isIgnoredJid(jid: string | undefined): boolean {
  if (!jid) return true
  return (
    jid.endsWith('@g.us') ||
    jid.endsWith('@broadcast') ||
    jid.endsWith('@newsletter') ||
    jid === 'status@broadcast'
  )
}

/** Customer phone (digits). WhatsApp may address by LID; the phone then
 *  rides in `remoteJidAlt` / `senderPn`. */
export function resolvePhone(data: EvoMessageData): string | null {
  const key = data.key ?? {}
  return (
    jidToPhone(key.remoteJid) ??
    jidToPhone(key.remoteJidAlt) ??
    jidToPhone(key.senderPn) ??
    jidToPhone(data.senderPn) ??
    (key.senderPn ? digitsOnly(key.senderPn) || null : null)
  )
}

export function timestampSeconds(ts: EvoMessageData['messageTimestamp']): string {
  let n: number | undefined
  if (typeof ts === 'number') n = ts
  else if (typeof ts === 'string') n = Number(ts)
  else if (ts && typeof ts === 'object' && typeof ts.low === 'number') n = ts.low
  if (!n || !Number.isFinite(n)) n = Math.floor(Date.now() / 1000)
  if (n > 1e12) n = Math.floor(n / 1000)
  return String(Math.floor(n))
}

type Msg = Record<string, unknown>

function unwrap(message: Msg | null | undefined): Msg {
  let m = (message ?? {}) as Msg
  // ephemeral / view-once / edited wrappers
  for (let i = 0; i < 4; i++) {
    const inner =
      (m.ephemeralMessage as Msg | undefined)?.message ??
      (m.viewOnceMessage as Msg | undefined)?.message ??
      (m.viewOnceMessageV2 as Msg | undefined)?.message ??
      (m.documentWithCaptionMessage as Msg | undefined)?.message
    if (!inner) break
    m = inner as Msg
  }
  return m
}

function contextId(m: Msg): string | undefined {
  for (const v of Object.values(m)) {
    if (v && typeof v === 'object') {
      const ci = (v as Msg).contextInfo as { stanzaId?: string } | undefined
      if (ci?.stanzaId) return ci.stanzaId
    }
  }
  return undefined
}

/** Plain text of a message (for admin commands and phone echoes). */
export function extractText(message: Msg | null | undefined): string {
  const m = unwrap(message)
  if (typeof m.conversation === 'string') return m.conversation
  const ext = m.extendedTextMessage as { text?: string } | undefined
  if (ext?.text) return ext.text
  for (const k of ['imageMessage', 'videoMessage', 'documentMessage']) {
    const cap = (m[k] as { caption?: string } | undefined)?.caption
    if (cap) return cap
  }
  const btn = m.buttonsResponseMessage as { selectedDisplayText?: string } | undefined
  if (btn?.selectedDisplayText) return btn.selectedDisplayText
  const list = m.listResponseMessage as { title?: string } | undefined
  if (list?.title) return list.title
  return ''
}

export function extractQuotedId(message: Msg | null | undefined): string | null {
  return contextId(unwrap(message)) ?? null
}

export interface MediaRef {
  id: string
  mime: string
}

export interface MetaInboundMessage {
  id: string
  from: string
  timestamp: string
  type: string
  [key: string]: unknown
}

/**
 * Build the Meta `messages[0]` object. Returns null for content the CRM
 * can't represent (protocol messages, polls, …). `media` is filled with
 * the id/mime to cache for later download.
 */
export function toMetaMessage(
  data: EvoMessageData,
  phone: string,
): { message: MetaInboundMessage; media: MediaRef | null } | null {
  const id = data.key?.id
  if (!id) return null
  const m = unwrap(data.message)
  const base = { id, from: phone, timestamp: timestampSeconds(data.messageTimestamp) }
  const ctx = contextId(m)
  const withCtx = <T extends Record<string, unknown>>(o: T) => (ctx ? { ...o, context: { id: ctx } } : o)

  if (typeof m.conversation === 'string' || (m.extendedTextMessage as Msg | undefined)?.text) {
    return { message: withCtx({ ...base, type: 'text', text: { body: extractText(m) } }), media: null }
  }

  const mediaKinds: Array<[string, 'image' | 'video' | 'document' | 'audio' | 'sticker']> = [
    ['imageMessage', 'image'],
    ['videoMessage', 'video'],
    ['documentMessage', 'document'],
    ['audioMessage', 'audio'],
    ['stickerMessage', 'sticker'],
  ]
  for (const [field, type] of mediaKinds) {
    const media = m[field] as { mimetype?: string; caption?: string; fileName?: string } | undefined
    if (!media) continue
    const mime = (media.mimetype ?? 'application/octet-stream').split(';')[0].trim()
    const payload: Record<string, unknown> = { id, mime_type: mime }
    if (media.caption) payload.caption = media.caption
    if (type === 'document' && media.fileName) payload.filename = media.fileName
    return {
      message: withCtx({ ...base, type, [type]: payload }),
      media: { id, mime },
    }
  }

  const loc = m.locationMessage as
    | { degreesLatitude?: number; degreesLongitude?: number; name?: string; address?: string }
    | undefined
  if (loc && typeof loc.degreesLatitude === 'number' && typeof loc.degreesLongitude === 'number') {
    return {
      message: {
        ...base,
        type: 'location',
        location: {
          latitude: loc.degreesLatitude,
          longitude: loc.degreesLongitude,
          name: loc.name,
          address: loc.address,
        },
      },
      media: null,
    }
  }

  const reaction = m.reactionMessage as { key?: { id?: string }; text?: string } | undefined
  if (reaction?.key?.id) {
    return {
      message: { ...base, type: 'reaction', reaction: { message_id: reaction.key.id, emoji: reaction.text ?? '' } },
      media: null,
    }
  }

  const text = extractText(m)
  if (text) return { message: withCtx({ ...base, type: 'text', text: { body: text } }), media: null }
  return null
}

export function buildMetaMessagesPayload(args: {
  instance: string
  phone: string
  pushName?: string
  message: MetaInboundMessage
}) {
  return {
    object: 'whatsapp_business_account',
    entry: [
      {
        id: 'evolution',
        changes: [
          {
            field: 'messages',
            value: {
              messaging_product: 'whatsapp',
              metadata: { display_phone_number: '', phone_number_id: args.instance },
              contacts: [{ profile: { name: args.pushName || undefined }, wa_id: args.phone }],
              messages: [args.message],
            },
          },
        ],
      },
    ],
  }
}

const STATUS_MAP: Record<string, string> = {
  SERVER_ACK: 'sent',
  DELIVERY_ACK: 'delivered',
  READ: 'read',
  PLAYED: 'read',
  ERROR: 'failed',
  '2': 'sent',
  '3': 'delivered',
  '4': 'read',
  '5': 'read',
}

export function mapStatus(status: unknown): string | null {
  if (status === undefined || status === null) return null
  return STATUS_MAP[String(status).toUpperCase()] ?? null
}

export function buildMetaStatusPayload(args: {
  instance: string
  id: string
  status: string
  recipientPhone: string
}) {
  return {
    object: 'whatsapp_business_account',
    entry: [
      {
        id: 'evolution',
        changes: [
          {
            field: 'messages',
            value: {
              messaging_product: 'whatsapp',
              metadata: { display_phone_number: '', phone_number_id: args.instance },
              statuses: [
                {
                  id: args.id,
                  status: args.status,
                  timestamp: String(Math.floor(Date.now() / 1000)),
                  recipient_id: args.recipientPhone,
                },
              ],
            },
          },
        ],
      },
    ],
  }
}
