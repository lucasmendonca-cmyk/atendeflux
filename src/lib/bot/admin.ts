/**
 * Admin channel: messages from the owner's personal number (bot
 * settings → admin_phone) to the CRM number are commands or relayed
 * replies, never customer messages.
 *
 *   quoting an alert + text   → sent to that customer from the CRM number
 *   quoting an alert + #bot   → hand the thread back to the bot
 *   #pausar / #status / #ajuda
 *   número do alerta (migration 079): "#bot 2", "#pausar 2", "#2 texto"
 *   #pausar todos               → pausa todas as conversas aguardando humano
 *   text without quote        → the one conversation waiting for a human, or the
 *                               one you were just talking to (within the
 *                               "human idle" window). Otherwise nothing is sent
 *                               and you're asked to quote an alert.
 */
import type { SupabaseClient } from '@supabase/supabase-js'
import { engineSendText } from '@/lib/flows/meta-send'
import { digitsOnly } from '@/lib/evolution/client'
import { markHumanReplied, pauseBot, resumeBot, sendAdminMessage } from './handoff'
import type { BotSettings } from './settings'
import { findByAdminRef, parseAdminCommand } from './admin-ref'

const HELP = [
  '🤖 Comandos (cite o alerta ou use o número dele, ex.: 2):',
  '• texto normal citando o alerta, ou #2 texto → vai para o cliente',
  '• #bot ou #bot 2 → devolve a conversa ao bot',
  '• #pausar ou #pausar 2 → bot fica quieto nessa conversa até #bot',
  '• #pausar todos → pausa todas as conversas aguardando humano',
  '• #status → conversas aguardando humano (com os números)',
  '• #ajuda → esta lista',
].join('\n')

export function isAdminSender(settings: BotSettings, phone: string | null): boolean {
  if (!settings.adminPhone || !phone) return false
  const a = digitsOnly(settings.adminPhone)
  const p = digitsOnly(phone)
  if (!a || !p) return false
  if (a === p) return true
  // Brazilian 9th-digit variants (55 + DDD + 8/9 digits).
  const strip9 = (n: string) => (n.startsWith('55') && n.length === 13 ? n.slice(0, 4) + n.slice(5) : n)
  return strip9(a) === strip9(p)
}

/** Unquoted text only follows an alert this recent (or a live chat). */
export const RELAY_WINDOW_FALLBACK_MIN = 30

export async function resolveTarget(
  db: SupabaseClient,
  accountId: string,
  quotedId: string | null,
  windowMinutes: number = RELAY_WINDOW_FALLBACK_MIN,
  now: Date = new Date(),
): Promise<{ conversationId: string | null; ambiguous: boolean }> {
  if (quotedId) {
    const { data } = await db
      .from('bot_admin_alerts')
      .select('conversation_id')
      .eq('message_id', quotedId)
      .eq('account_id', accountId)
      .maybeSingle()
    if (data?.conversation_id) return { conversationId: data.conversation_id, ambiguous: false }
  }
  const { data: waiting } = await db
    .from('conversations')
    .select('id')
    .eq('account_id', accountId)
    .not('human_requested_at', 'is', null)
    .limit(2)
  if (waiting && waiting.length > 1) return { conversationId: null, ambiguous: true }
  if (waiting && waiting.length === 1) return { conversationId: waiting[0].id, ambiguous: false }

  // Nobody waiting: keep talking to the last alerted customer only while
  // that chat is still live (alert or a human reply inside the window).
  // Past that, an unquoted text is NOT relayed — it's probably meant for
  // something else (bug: a long personal text went to an old customer).
  const { data: last } = await db
    .from('bot_admin_alerts')
    .select('conversation_id, created_at')
    .eq('account_id', accountId)
    .order('created_at', { ascending: false })
    .limit(1)
  const alert = last?.[0]
  if (!alert?.conversation_id) return { conversationId: null, ambiguous: false }
  const { data: conv } = await db
    .from('conversations')
    .select('human_last_reply_at')
    .eq('id', alert.conversation_id)
    .eq('account_id', accountId)
    .maybeSingle()
  const lastActivity = Math.max(
    new Date(alert.created_at as string).getTime() || 0,
    conv?.human_last_reply_at ? new Date(conv.human_last_reply_at as string).getTime() : 0,
  )
  const windowMs = Math.max(1, windowMinutes) * 60_000
  if (now.getTime() - lastActivity <= windowMs) {
    return { conversationId: alert.conversation_id as string, ambiguous: false }
  }
  return { conversationId: null, ambiguous: false }
}

async function statusText(db: SupabaseClient, accountId: string): Promise<string> {
  const { data } = await db
    .from('conversations')
    .select('id, human_requested_at, admin_ref, contacts(name, phone)')
    .eq('account_id', accountId)
    .not('human_requested_at', 'is', null)
    .order('human_requested_at', { ascending: true })
    .limit(20)
  if (!data || data.length === 0) return '✅ Nenhuma conversa aguardando humano.'
  const lines = data.map((c) => {
    const contact = (Array.isArray(c.contacts) ? c.contacts[0] : c.contacts) as
      | { name?: string; phone?: string }
      | null
    const mins = Math.round((Date.now() - new Date(c.human_requested_at as string).getTime()) / 60_000)
    const ref = c.admin_ref ? `#${c.admin_ref} ` : ''
    return `• ${ref}${contact?.name || contact?.phone || 'Cliente'} — há ${mins} min — wa.me/${digitsOnly(contact?.phone ?? '')}`
  })
  return `⏳ Aguardando humano (${data.length}):\n${lines.join('\n')}`
}

export async function handleAdminMessage(args: {
  db: SupabaseClient
  accountId: string
  userId: string
  settings: BotSettings
  text: string
  quotedId: string | null
}): Promise<void> {
  const { db, accountId, userId, settings } = args
  const text = args.text.trim()
  if (!text) return
  const reply = (msg: string, conversationId?: string) =>
    sendAdminMessage(db, settings, accountId, msg, conversationId)

  const parsed = parseAdminCommand(text)
  const cmd = parsed.kind === 'cmd' ? parsed.cmd : null

  if (cmd === '#ajuda' || cmd === '#help') {
    await reply(HELP)
    return
  }
  if (cmd === '#status') {
    await reply(await statusText(db, accountId))
    return
  }

  if (cmd === '#pausar' && parsed.kind === 'cmd' && parsed.all) {
    const { data: waiting } = await db
      .from('conversations')
      .select('id')
      .eq('account_id', accountId)
      .not('human_requested_at', 'is', null)
      .limit(200)
    const ids = (waiting ?? []).map((w) => w.id as string)
    if (ids.length === 0) {
      await reply('✅ Nenhuma conversa aguardando humano para pausar.')
      return
    }
    const list = await statusText(db, accountId)
    for (const id of ids) await pauseBot(db, accountId, id)
    await reply(`⏸️ Bot pausado em ${ids.length} conversa(s). Use #bot N para reativar uma.\n\n${list.replace(/^⏳ Aguardando humano/, 'Pausadas')}`)
    return
  }

  // Número do alerta: "#2 texto", "#bot 2", "#pausar 2".
  const ref = parsed.kind === 'relayRef' ? parsed.ref : parsed.kind === 'cmd' ? parsed.ref : null
  let target: { conversationId: string | null; ambiguous: boolean }
  if (ref !== null) {
    const id = await findByAdminRef(db, accountId, ref)
    if (!id) {
      await reply(`⚠️ Não achei a conversa #${ref}.\n\n${await statusText(db, accountId)}`)
      return
    }
    target = { conversationId: id, ambiguous: false }
  } else {
    const window = settings.humanIdleMinutes > 0 ? settings.humanIdleMinutes : RELAY_WINDOW_FALLBACK_MIN
    target = await resolveTarget(db, accountId, args.quotedId, window)
  }
  if (target.ambiguous) {
    await reply(
      'Tem mais de uma conversa aguardando. Use o número do alerta (ex.: #bot 2, #pausar 2, #2 texto), cite o alerta ou mande #pausar todos.\n\n' +
        (await statusText(db, accountId)),
    )
    return
  }
  if (!target.conversationId) {
    await reply(
      '⚠️ Não enviei: nenhuma conversa em atendimento agora. Para falar com um cliente, responda citando o alerta dele.\n\n' + HELP,
    )
    return
  }
  const conversationId = target.conversationId

  if (cmd === '#bot') {
    await resumeBot({ db, accountId, userId, conversationId, sendBusyMessage: true })
    await reply(
      `✅ Conversa${ref !== null ? ` #${ref}` : ''} devolvida ao bot. Os lembretes continuam até alguém responder.`,
      conversationId,
    )
    return
  }
  if (cmd === '#pausar') {
    await pauseBot(db, accountId, conversationId)
    await reply(
      `⏸️ Bot pausado nessa conversa${ref !== null ? ` (#${ref})` : ''}. Mande #bot${ref !== null ? ` ${ref}` : ' (citando o alerta)'} para reativar.`,
      conversationId,
    )
    return
  }
  if (cmd) {
    await reply(`Comando desconhecido: ${cmd}\n\n${HELP}`)
    return
  }

  // Relay to the customer.
  const relayText = parsed.kind === 'relayRef' ? parsed.text : text
  if (!relayText) {
    await reply(`Escreva a mensagem depois do número, ex.: #${ref ?? 1} Olá, já vou te atender.`)
    return
  }
  const { data: conv } = await db
    .from('conversations')
    .select('contact_id')
    .eq('id', conversationId)
    .eq('account_id', accountId)
    .maybeSingle()
  if (!conv) return
  try {
    await engineSendText({ accountId, userId, conversationId, contactId: conv.contact_id, text: relayText, asHuman: true })
    await markHumanReplied(db, accountId, conversationId)
  } catch (err) {
    await reply(`❌ Não consegui enviar: ${err instanceof Error ? err.message : err}`, conversationId)
  }
}
