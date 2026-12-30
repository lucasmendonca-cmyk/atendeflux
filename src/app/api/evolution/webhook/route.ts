/**
 * Inbound webhook for the Evolution API (WhatsApp via QR code).
 *
 * Evolution posts every event of the instance here (URL configured by
 * `/api/evolution/setup`, protected by `?token=EVOLUTION_WEBHOOK_TOKEN`).
 *
 *  - customer messages   → re-shaped to Meta's webhook format and handed
 *                          to the regular `/api/whatsapp/webhook` handler,
 *                          so contacts, flows, automations and the AI bot
 *                          run exactly as they do on the Cloud API.
 *  - admin number        → bot commands / relayed replies (lib/bot/admin)
 *  - fromMe, not ours    → the owner typed on the phone: logged in the
 *                          thread as an agent message and the bot pauses.
 *  - status updates      → sent / delivered / read ticks.
 *  - connection updates  → whatsapp_config.status.
 */
import crypto from 'node:crypto'
import { NextResponse, after } from 'next/server'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { readCappedBody } from '@/lib/whatsapp/webhook-body'
import { parseAppSecrets } from '@/lib/whatsapp/webhook-signature'
import { POST as metaWebhookPOST } from '@/app/api/whatsapp/webhook/route'
import {
  isEvolutionMode,
  rememberInboundJid,
  rememberMediaMime,
  wasSentByUs,
} from '@/lib/evolution/client'
import {
  buildMetaMessagesPayload,
  buildMetaStatusPayload,
  extractQuotedId,
  extractText,
  isIgnoredJid,
  mapStatus,
  normalizeEvent,
  resolvePhone,
  toMetaMessage,
  type EvoEnvelope,
  type EvoMessageData,
} from '@/lib/evolution/inbound'
import { findExistingContact } from '@/lib/contacts/dedupe'
import { loadBotSettings } from '@/lib/bot/settings'
import { handleAdminMessage, isAdminSender } from '@/lib/bot/admin'
import { markHumanReplied } from '@/lib/bot/handoff'

export const maxDuration = 60

let _admin: SupabaseClient | null = null
function db(): SupabaseClient {
  if (!_admin) {
    _admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)
  }
  return _admin
}

function tokenOk(request: Request): boolean {
  const expected = (process.env.EVOLUTION_WEBHOOK_TOKEN ?? '').trim()
  if (!expected) return false
  const url = new URL(request.url)
  const presented = url.searchParams.get('token') ?? request.headers.get('x-webhook-token') ?? ''
  const a = crypto.createHash('sha256').update(expected).digest()
  const b = crypto.createHash('sha256').update(presented).digest()
  return crypto.timingSafeEqual(a, b)
}

interface ConfigRow {
  id: string
  account_id: string
  user_id: string
}

async function loadConfig(instance: string): Promise<ConfigRow | null> {
  const { data } = await db()
    .from('whatsapp_config')
    .select('id, account_id, user_id')
    .eq('phone_number_id', instance)
    .limit(2)
  if (!data || data.length !== 1) {
    if (data && data.length > 1) console.error('[evolution] several configs for instance', instance)
    return null
  }
  return data[0] as ConfigRow
}

/** Hand a Meta-shaped payload to the Cloud API webhook handler. */
async function forwardToMetaPipeline(payload: unknown): Promise<void> {
  const secret = parseAppSecrets(process.env.META_APP_SECRET)[0]
  if (!secret) {
    console.error('[evolution] META_APP_SECRET is required (any random string) to forward events')
    return
  }
  const raw = JSON.stringify(payload)
  const signature = 'sha256=' + crypto.createHmac('sha256', secret).update(raw).digest('hex')
  const res = await metaWebhookPOST(
    new Request('http://internal/api/whatsapp/webhook', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-hub-signature-256': signature },
      body: raw,
    }),
  )
  if (!res.ok) console.error('[evolution] internal webhook rejected event:', res.status)
}

export async function POST(request: Request) {
  if (!isEvolutionMode()) {
    return NextResponse.json({ error: 'Evolution mode disabled' }, { status: 404 })
  }
  if (!tokenOk(request)) {
    return NextResponse.json({ error: 'Invalid token' }, { status: 401 })
  }
  const raw = await readCappedBody(request)
  if (raw === null) return NextResponse.json({ error: 'Payload too large' }, { status: 413 })

  let body: EvoEnvelope
  try {
    body = JSON.parse(raw) as EvoEnvelope
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })
  }

  after(async () => {
    try {
      await processEvent(body)
    } catch (err) {
      console.error('[evolution] event processing failed:', err)
    }
  })
  return NextResponse.json({ status: 'received' })
}

async function processEvent(body: EvoEnvelope): Promise<void> {
  const event = normalizeEvent(body.event)
  const instance = body.instance ?? process.env.EVOLUTION_INSTANCE ?? ''
  if (!instance) return
  const config = await loadConfig(instance)
  if (!config) {
    console.warn('[evolution] no whatsapp_config for instance', instance, '— open Settings → WhatsApp and connect')
    return
  }

  if (event === 'connection.update') {
    const state = (body.data as { state?: string } | undefined)?.state
    if (state === 'open' || state === 'close') {
      await db()
        .from('whatsapp_config')
        .update({
          status: state === 'open' ? 'connected' : 'disconnected',
          ...(state === 'open' ? { connected_at: new Date().toISOString() } : {}),
        })
        .eq('id', config.id)
    }
    return
  }

  if (event === 'messages.update') {
    const items = Array.isArray(body.data) ? body.data : [body.data]
    for (const item of items as Array<Record<string, unknown>>) {
      const key = (item?.key ?? {}) as { id?: string; remoteJid?: string }
      const id = (item?.keyId as string | undefined) ?? key.id
      const status = mapStatus(item?.status)
      const jid = (item?.remoteJid as string | undefined) ?? key.remoteJid
      if (!id || !status || isIgnoredJid(jid)) continue
      await forwardToMetaPipeline(
        buildMetaStatusPayload({ instance, id, status, recipientPhone: (jid ?? '').split('@')[0] }),
      )
    }
    return
  }

  if (event !== 'messages.upsert') return

  const data = body.data as EvoMessageData | { messages?: EvoMessageData[] } | EvoMessageData[] | undefined
  const list: EvoMessageData[] = Array.isArray(data)
    ? data
    : data && 'messages' in data && Array.isArray(data.messages)
      ? data.messages
      : data
        ? [data as EvoMessageData]
        : []

  const settings = await loadBotSettings(db(), config.account_id)

  for (const msg of list) {
    const key = msg.key ?? {}
    if (!key.id || isIgnoredJid(key.remoteJid)) continue
    const phone = resolvePhone(msg)
    if (!phone) continue

    if (key.fromMe) {
      await handleOwnEcho(config, settings.adminPhone ? isAdminSender(settings, phone) : false, msg, phone)
      continue
    }

    if (isAdminSender(settings, phone)) {
      await handleAdminMessage({
        db: db(),
        accountId: config.account_id,
        userId: config.user_id,
        settings,
        text: extractText(msg.message),
        quotedId: extractQuotedId(msg.message),
      })
      continue
    }

    const translated = toMetaMessage(msg, phone)
    if (!translated) continue
    if (key.remoteJid) rememberInboundJid(key.id, key.remoteJid)
    if (translated.media) rememberMediaMime(translated.media.id, translated.media.mime)
    await forwardToMetaPipeline(
      buildMetaMessagesPayload({ instance, phone, pushName: msg.pushName, message: translated.message }),
    )
  }
}

/**
 * A fromMe message. Ours (API sends) are ignored; anything else was typed
 * by the owner on the phone → log it and pause the bot on that thread.
 */
/** Wait before treating a fromMe echo as a phone reply (see handleOwnEcho). */
const ECHO_SETTLE_MS = 2500

async function handleOwnEcho(
  config: ConfigRow,
  toAdmin: boolean,
  msg: EvoMessageData,
  phone: string,
): Promise<void> {
  const id = msg.key!.id!
  if (toAdmin || wasSentByUs(id)) return

  // The echo of a message WE just sent (bot reply, #bot busy message,
  // relay) can arrive before our send call returns and records its id.
  // Give that path a moment, then re-check — otherwise the echo would be
  // taken for a phone reply and pause the bot right after #bot.
  await new Promise((r) => setTimeout(r, ECHO_SETTLE_MS))
  if (wasSentByUs(id)) return

  const { data: existing } = await db().from('messages').select('id').eq('message_id', id).limit(1)
  if (existing && existing.length > 0) return

  const contact = await findExistingContact(db(), config.account_id, phone)
  if (!contact) return
  const { data: convs } = await db()
    .from('conversations')
    .select('id')
    .eq('account_id', config.account_id)
    .eq('contact_id', contact.id)
    .order('updated_at', { ascending: false })
    .limit(1)
  const conversationId = convs?.[0]?.id as string | undefined
  if (!conversationId) return

  const translated = toMetaMessage(msg, phone)
  if (!translated) return
  const m = translated.message
  if (translated.media) rememberMediaMime(translated.media.id, translated.media.mime)

  const isMedia = ['image', 'video', 'document', 'audio', 'sticker'].includes(m.type)
  const mediaPayload = isMedia ? (m[m.type] as { caption?: string; mime_type?: string }) : null
  const text =
    m.type === 'text'
      ? ((m.text as { body?: string }).body ?? '')
      : (mediaPayload?.caption ?? null)

  const contentType = m.type === 'sticker' ? 'image' : isMedia ? m.type : m.type === 'location' ? 'location' : 'text'
  if (m.type === 'reaction') return

  // Same text sent by the CRM (bot/agent) in the last 2 minutes → our own
  // echo whose id we never saw; not a reply typed on the phone.
  if (text) {
    const since = new Date(Date.now() - 120_000).toISOString()
    const { data: recent } = await db()
      .from('messages')
      .select('id')
      .eq('conversation_id', conversationId)
      .in('sender_type', ['bot', 'agent'])
      .eq('content_text', text)
      .gte('created_at', since)
      .limit(1)
    if (recent && recent.length > 0) return
  }

  const { error } = await db()
    .from('messages')
    .upsert(
      {
        conversation_id: conversationId,
        sender_type: 'agent',
        content_type: contentType,
        content_text: text,
        media_url: isMedia ? `/api/whatsapp/media/${m.id}` : null,
        media_type: mediaPayload?.mime_type ?? null,
        message_id: m.id,
        status: 'sent',
        created_at: new Date(Number(m.timestamp) * 1000).toISOString(),
      },
      { onConflict: 'conversation_id,message_id', ignoreDuplicates: true },
    )
  if (error) {
    console.error('[evolution] could not log phone-sent message:', error.message)
    return
  }
  await db()
    .from('conversations')
    .update({
      last_message_text: text || `[${m.type}]`,
      last_message_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq('id', conversationId)
  await markHumanReplied(db(), config.account_id, conversationId)
}
