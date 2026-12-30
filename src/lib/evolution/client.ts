/**
 * Evolution API client (WhatsApp via QR code / Baileys).
 *
 * Activated with `WHATSAPP_PROVIDER=evolution`. In that mode every
 * outbound call that used to hit Meta's Graph API is translated here
 * (see `meta-api.ts` → `postToMessagesEndpoint`), and inbound events
 * arrive at `/api/evolution/webhook`, which re-shapes them into Meta's
 * webhook format so the existing pipeline (contacts, conversations,
 * flows, automations, AI) runs unchanged.
 *
 * Env:
 *   EVOLUTION_API_URL   e.g. http://evolution:8080 (internal Docker URL)
 *   EVOLUTION_API_KEY   global API key of the Evolution server
 *   EVOLUTION_INSTANCE  instance name (one WhatsApp number), e.g. "crm"
 */

export function isEvolutionMode(): boolean {
  return (process.env.WHATSAPP_PROVIDER ?? '').trim().toLowerCase() === 'evolution'
}

export interface EvolutionEnv {
  baseUrl: string
  apiKey: string
  instance: string
}

export function evolutionEnv(): EvolutionEnv {
  const baseUrl = (process.env.EVOLUTION_API_URL ?? '').trim().replace(/\/+$/, '')
  const apiKey = (process.env.EVOLUTION_API_KEY ?? '').trim()
  const instance = (process.env.EVOLUTION_INSTANCE ?? 'crm').trim()
  if (!baseUrl || !apiKey) {
    throw new Error('Evolution API não configurada: defina EVOLUTION_API_URL e EVOLUTION_API_KEY.')
  }
  return { baseUrl, apiKey, instance }
}

export class EvolutionApiError extends Error {
  constructor(
    message: string,
    readonly httpStatus: number,
  ) {
    super(message)
    this.name = 'EvolutionApiError'
  }
}

const REQUEST_TIMEOUT_MS = 30_000

export async function evolutionRequest<T = unknown>(
  method: 'GET' | 'POST' | 'DELETE' | 'PUT',
  path: string,
  body?: unknown,
): Promise<T> {
  const env = evolutionEnv()
  const res = await fetch(`${env.baseUrl}${path}`, {
    method,
    headers: { apikey: env.apiKey, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  })
  const text = await res.text()
  let data: unknown = null
  try {
    data = text ? JSON.parse(text) : null
  } catch {
    data = text
  }
  if (!res.ok) {
    throw new EvolutionApiError(
      `Evolution API ${res.status}: ${describeError(data)}`,
      res.status,
    )
  }
  return data as T
}

function describeError(data: unknown): string {
  if (!data) return 'sem corpo'
  if (typeof data === 'string') return data.slice(0, 300)
  const d = data as { response?: { message?: unknown }; message?: unknown; error?: unknown }
  const msg = d.response?.message ?? d.message ?? d.error
  try {
    return typeof msg === 'string' ? msg : JSON.stringify(msg ?? data).slice(0, 300)
  } catch {
    return 'erro desconhecido'
  }
}

// ------------------------------------------------------------
// JID helpers
// ------------------------------------------------------------

export function digitsOnly(value: string): string {
  return value.replace(/\D/g, '')
}

export function toJid(phoneOrJid: string): string {
  if (phoneOrJid.includes('@')) return phoneOrJid
  return `${digitsOnly(phoneOrJid)}@s.whatsapp.net`
}

export function jidToPhone(jid: string | null | undefined): string | null {
  if (!jid) return null
  if (!jid.endsWith('@s.whatsapp.net') && !jid.endsWith('@c.us')) return null
  const phone = digitsOnly(jid.split('@')[0].split(':')[0])
  return phone || null
}

// ------------------------------------------------------------
// Ids we sent ourselves.
//
// Evolution echoes every message the instance sends (fromMe=true) back
// through the webhook — ours AND the ones the owner types on the phone.
// Ids minted by our own API calls are remembered here so the webhook can
// tell them apart before the DB row is even written. The DB check in the
// webhook covers process restarts.
// ------------------------------------------------------------

const SENT_TTL_MS = 10 * 60 * 1000
const sentIds = new Map<string, number>()

export function rememberSentId(id: string): void {
  const now = Date.now()
  sentIds.set(id, now + SENT_TTL_MS)
  if (sentIds.size > 5000) {
    for (const [k, exp] of sentIds) if (exp < now) sentIds.delete(k)
  }
}

export function wasSentByUs(id: string): boolean {
  const exp = sentIds.get(id)
  if (exp === undefined) return false
  if (exp < Date.now()) {
    sentIds.delete(id)
    return false
  }
  return true
}

// Remote JID of inbound messages, so read receipts / typing (which Meta
// addresses by message id only) can be routed. Best-effort, in memory.
const inboundJids = new Map<string, string>()
export function rememberInboundJid(messageId: string, jid: string): void {
  inboundJids.set(messageId, jid)
  if (inboundJids.size > 5000) {
    const first = inboundJids.keys().next().value
    if (first) inboundJids.delete(first)
  }
}
export function inboundJidFor(messageId: string): string | undefined {
  return inboundJids.get(messageId)
}

// MIME types of inbound media, keyed by message id (= our media id).
const mediaMimes = new Map<string, string>()
export function rememberMediaMime(messageId: string, mime: string): void {
  mediaMimes.set(messageId, mime)
  if (mediaMimes.size > 5000) {
    const first = mediaMimes.keys().next().value
    if (first) mediaMimes.delete(first)
  }
}
export function mediaMimeFor(messageId: string): string | undefined {
  return mediaMimes.get(messageId)
}

// ------------------------------------------------------------
// Sending
// ------------------------------------------------------------

interface EvolutionSendResponse {
  key?: { id?: string }
}

function sentId(res: EvolutionSendResponse | null): string {
  const id = res?.key?.id
  if (!id) throw new EvolutionApiError('Evolution API não devolveu o id da mensagem', 502)
  rememberSentId(id)
  return id
}

function quoted(contextMessageId?: string): Record<string, unknown> {
  return contextMessageId ? { quoted: { key: { id: contextMessageId } } } : {}
}

export async function evoSendText(args: {
  to: string
  text: string
  contextMessageId?: string
}): Promise<string> {
  const { instance } = evolutionEnv()
  const res = await evolutionRequest<EvolutionSendResponse>(
    'POST',
    `/message/sendText/${encodeURIComponent(instance)}`,
    { number: digitsOnly(args.to), text: args.text, ...quoted(args.contextMessageId) },
  )
  return sentId(res)
}

export async function evoSendMedia(args: {
  to: string
  kind: 'image' | 'video' | 'document' | 'audio'
  link: string
  caption?: string
  filename?: string
  contextMessageId?: string
}): Promise<string> {
  const { instance } = evolutionEnv()
  if (args.kind === 'audio') {
    const res = await evolutionRequest<EvolutionSendResponse>(
      'POST',
      `/message/sendWhatsAppAudio/${encodeURIComponent(instance)}`,
      { number: digitsOnly(args.to), audio: args.link, ...quoted(args.contextMessageId) },
    )
    return sentId(res)
  }
  const res = await evolutionRequest<EvolutionSendResponse>(
    'POST',
    `/message/sendMedia/${encodeURIComponent(instance)}`,
    {
      number: digitsOnly(args.to),
      mediatype: args.kind,
      media: args.link,
      ...(args.caption ? { caption: args.caption } : {}),
      ...(args.filename ? { fileName: args.filename } : {}),
      ...quoted(args.contextMessageId),
    },
  )
  return sentId(res)
}

export async function evoSendReaction(args: {
  to: string
  targetMessageId: string
  emoji: string
}): Promise<string> {
  const { instance } = evolutionEnv()
  const res = await evolutionRequest<EvolutionSendResponse>(
    'POST',
    `/message/sendReaction/${encodeURIComponent(instance)}`,
    {
      key: { remoteJid: toJid(args.to), fromMe: false, id: args.targetMessageId },
      reaction: args.emoji,
    },
  )
  return res?.key?.id ? sentId(res) : `reaction-${args.targetMessageId}`
}

/** Mark read + show "digitando…". Best-effort; callers swallow errors. */
export async function evoReadAndTyping(messageId: string): Promise<void> {
  const jid = inboundJidFor(messageId)
  if (!jid) return
  const { instance } = evolutionEnv()
  await evolutionRequest('POST', `/chat/markMessageAsRead/${encodeURIComponent(instance)}`, {
    readMessages: [{ remoteJid: jid, fromMe: false, id: messageId }],
  }).catch(() => {})
  await evolutionRequest('POST', `/chat/sendPresence/${encodeURIComponent(instance)}`, {
    number: jid.split('@')[0],
    delay: 3000,
    presence: 'composing',
  }).catch(() => {})
}

// ------------------------------------------------------------
// Media download
// ------------------------------------------------------------

export const EVOLUTION_MEDIA_URL_PREFIX = 'evolution-media://'

export async function evoDownloadMedia(
  messageId: string,
): Promise<{ buffer: Buffer; contentType: string }> {
  const { instance } = evolutionEnv()
  const res = await evolutionRequest<{ base64?: string; mimetype?: string }>(
    'POST',
    `/chat/getBase64FromMediaMessage/${encodeURIComponent(instance)}`,
    { message: { key: { id: messageId } }, convertToMp4: false },
  )
  if (!res?.base64) throw new EvolutionApiError('Mídia indisponível na Evolution API', 404)
  const raw = res.base64.includes(',') ? res.base64.split(',').pop()! : res.base64
  return {
    buffer: Buffer.from(raw, 'base64'),
    contentType: res.mimetype || mediaMimeFor(messageId) || 'application/octet-stream',
  }
}

// ------------------------------------------------------------
// Instance management (QR code)
// ------------------------------------------------------------

export type EvolutionState = 'open' | 'connecting' | 'close' | 'missing'

export async function evoConnectionState(): Promise<EvolutionState> {
  const { instance } = evolutionEnv()
  try {
    const res = await evolutionRequest<{ instance?: { state?: string }; state?: string }>(
      'GET',
      `/instance/connectionState/${encodeURIComponent(instance)}`,
    )
    const state = res?.instance?.state ?? res?.state
    if (state === 'open' || state === 'connecting' || state === 'close') return state
    return 'close'
  } catch (err) {
    if (err instanceof EvolutionApiError && err.httpStatus === 404) return 'missing'
    throw err
  }
}

export const EVOLUTION_WEBHOOK_EVENTS = [
  'MESSAGES_UPSERT',
  'MESSAGES_UPDATE',
  'CONNECTION_UPDATE',
] as const

/** Create the instance if needed and (re)point its webhook at the CRM. */
export async function evoEnsureInstance(webhookUrl: string): Promise<void> {
  const { instance } = evolutionEnv()
  const state = await evoConnectionState()
  const webhook = {
    enabled: true,
    url: webhookUrl,
    byEvents: false,
    base64: false,
    events: [...EVOLUTION_WEBHOOK_EVENTS],
  }
  if (state === 'missing') {
    await evolutionRequest('POST', '/instance/create', {
      instanceName: instance,
      integration: 'WHATSAPP-BAILEYS',
      qrcode: true,
      groupsIgnore: true,
      webhook,
    })
    return
  }
  await evolutionRequest('POST', `/webhook/set/${encodeURIComponent(instance)}`, { webhook })
}

/** QR code (data URL) to pair the phone, or null when already connected. */
export async function evoQrCode(): Promise<{ qr: string | null; pairingCode: string | null }> {
  const { instance } = evolutionEnv()
  const res = await evolutionRequest<{ base64?: string; pairingCode?: string; code?: string }>(
    'GET',
    `/instance/connect/${encodeURIComponent(instance)}`,
  )
  return { qr: res?.base64 ?? null, pairingCode: res?.pairingCode ?? null }
}

export async function evoLogout(): Promise<void> {
  const { instance } = evolutionEnv()
  await evolutionRequest('DELETE', `/instance/logout/${encodeURIComponent(instance)}`)
}

/** Own number of the connected instance, digits only. */
export async function evoOwnNumber(): Promise<string | null> {
  const { instance } = evolutionEnv()
  try {
    const res = await evolutionRequest<Array<{ name?: string; ownerJid?: string; owner?: string }>>(
      'GET',
      `/instance/fetchInstances?instanceName=${encodeURIComponent(instance)}`,
    )
    const row = Array.isArray(res) ? res[0] : null
    return jidToPhone(row?.ownerJid ?? row?.owner ?? null)
  } catch {
    return null
  }
}
