/**
 * Human handoff for the auto-reply bot.
 *
 *  - requestHuman: the bot (or the customer) asked for a person → pause
 *    the bot on that thread, tell the customer, alert the admin number.
 *  - markHumanReplied: a human answered (phone, inbox or admin relay) →
 *    stop reminders, keep the bot quiet for `human_idle_minutes`.
 *  - resumeBot: `#bot` → hand the thread back to the bot, which tells the
 *    customer everyone is busy. Reminders keep running until a human
 *    actually replies.
 *  - runHandoffReminders: cron tick that re-alerts the admin.
 */
import type { SupabaseClient } from '@supabase/supabase-js'
import { evoSendText, isEvolutionMode, digitsOnly } from '@/lib/evolution/client'
import { engineSendText } from '@/lib/flows/meta-send'
import { fillTemplate, loadBotSettings, type BotSettings } from './settings'
import { assignAdminRef, readAdminRef } from './admin-ref'

/** Far-future pause used when `human_idle_minutes = 0` (manual resume only). */
const MANUAL_ONLY_PAUSE = '9999-12-31T00:00:00Z'

/** `ai_down`: nobody asked for a person, but no AI could answer. */
export type HandoffReason = 'ai_down'

interface ConversationForAlert {
  id: string
  account_id: string
  contact_id: string
}

async function contactInfo(
  db: SupabaseClient,
  contactId: string,
): Promise<{ name: string; phone: string }> {
  const { data } = await db.from('contacts').select('name, phone').eq('id', contactId).maybeSingle()
  return { name: data?.name || data?.phone || 'Cliente', phone: digitsOnly(data?.phone ?? '') }
}

async function lastCustomerText(db: SupabaseClient, conversationId: string): Promise<string | null> {
  const { data } = await db
    .from('messages')
    .select('content_text')
    .eq('conversation_id', conversationId)
    .eq('sender_type', 'customer')
    .order('created_at', { ascending: false })
    .limit(1)
  const text = data?.[0]?.content_text as string | null | undefined
  if (!text) return null
  return text.length > 200 ? `${text.slice(0, 197)}…` : text
}

/** Send a WhatsApp text to the admin number and remember its id. */
export async function sendAdminMessage(
  db: SupabaseClient,
  settings: BotSettings,
  accountId: string,
  text: string,
  conversationId?: string,
): Promise<string | null> {
  if (!settings.adminPhone || !isEvolutionMode()) return null
  try {
    const id = await evoSendText({ to: settings.adminPhone, text })
    if (conversationId) {
      await db
        .from('bot_admin_alerts')
        .insert({ message_id: id, account_id: accountId, conversation_id: conversationId })
    }
    return id
  } catch (err) {
    console.error('[bot] admin message failed:', err instanceof Error ? err.message : err)
    return null
  }
}

async function sendAlert(
  db: SupabaseClient,
  settings: BotSettings,
  conv: ConversationForAlert,
  reminder: number,
  reason?: HandoffReason,
): Promise<void> {
  const { name, phone } = await contactInfo(db, conv.contact_id)
  const ref = await readAdminRef(db, conv.id)
  const tag = ref ? `#${ref} · ` : ''
  const header =
    tag +
    (reason === 'ai_down'
      ? `⚠️ IA fora do ar: ${name} está esperando resposta`
      : fillTemplate(settings.handoffAlertTemplate, { nome: name, telefone: phone }))
  const lines = [reminder > 0 ? `⏰ Lembrete ${reminder}/${settings.reminderMax}: ${header}` : header]
  if (phone) lines.push(`wa.me/${phone}`)
  const last = await lastCustomerText(db, conv.id)
  if (last) lines.push(`“${last}”`)
  lines.push(
    ref
      ? `Responda citando esta mensagem ou use o número: #${ref} texto = vai pro cliente · #bot ${ref} · #pausar ${ref} · #pausar todos · #ajuda`
      : 'Responda citando esta mensagem: texto = vai pro cliente · #bot = devolve ao bot · #pausar · #ajuda',
  )
  await sendAdminMessage(db, settings, conv.account_id, lines.join('\n'), conv.id)
}

export async function requestHuman(args: {
  db: SupabaseClient
  accountId: string
  userId: string
  conversationId: string
  contactId: string
  settings?: BotSettings
  /** Text the bot produced alongside the handoff, if any. */
  customerText?: string | null
  reason?: HandoffReason
}): Promise<void> {
  const { db, accountId, conversationId, contactId } = args
  const settings = args.settings ?? (await loadBotSettings(db, accountId))

  const { data: conv } = await db
    .from('conversations')
    .select('id, account_id, contact_id, human_requested_at')
    .eq('id', conversationId)
    .maybeSingle()
  if (!conv) return

  // With the AI down the bot can't keep the customer company, so a thread
  // that was handed back with #bot goes through the full handoff again.
  if (conv.human_requested_at && args.reason !== 'ai_down') {
    // Already waiting for a human (bot was handed back with #bot):
    // don't re-alert, just keep the customer company.
    const text = args.customerText?.trim() || settings.busyMessage
    await engineSendText({ accountId, userId: args.userId, conversationId, contactId, text, aiGenerated: true })
    return
  }

  const now = new Date().toISOString()
  await db
    .from('conversations')
    .update({
      ai_autoreply_disabled: true,
      human_requested_at: now,
      handoff_reminders_sent: 0,
      handoff_last_alert_at: now,
    })
    .eq('id', conversationId)
  await assignAdminRef(db, accountId, conversationId)

  const text = args.customerText?.trim() || settings.handoffCustomerMessage
  if (text) {
    await engineSendText({ accountId, userId: args.userId, conversationId, contactId, text, aiGenerated: true }).catch(
      (err) => console.error('[bot] handoff message to customer failed:', err),
    )
  }
  await sendAlert(db, settings, conv as ConversationForAlert, 0, args.reason)
}

/** A human answered the customer: stop reminders and pause the bot. */
export async function markHumanReplied(
  db: SupabaseClient,
  accountId: string,
  conversationId: string,
): Promise<void> {
  try {
    const settings = await loadBotSettings(db, accountId)
    const now = new Date()
    const pausedUntil =
      settings.humanIdleMinutes === 0
        ? MANUAL_ONLY_PAUSE
        : new Date(now.getTime() + settings.humanIdleMinutes * 60_000).toISOString()
    await db
      .from('conversations')
      .update({
        human_requested_at: null,
        handoff_reminders_sent: 0,
        human_last_reply_at: now.toISOString(),
        ai_paused_until: pausedUntil,
        // The pause window (not the sticky flag) now decides when the bot
        // may answer again.
        ai_autoreply_disabled: false,
      })
      .eq('id', conversationId)
      .eq('account_id', accountId)
  } catch (err) {
    console.error('[bot] markHumanReplied failed:', err)
  }
}

/** `#bot`: give the thread back to the bot. */
export async function resumeBot(args: {
  db: SupabaseClient
  accountId: string
  userId: string
  conversationId: string
  sendBusyMessage: boolean
}): Promise<void> {
  const { db, accountId, conversationId } = args
  const { data: conv } = await db
    .from('conversations')
    .select('contact_id')
    .eq('id', conversationId)
    .eq('account_id', accountId)
    .maybeSingle()
  if (!conv) return
  await db
    .from('conversations')
    .update({ ai_autoreply_disabled: false, ai_paused_until: null, ai_reply_count: 0 })
    .eq('id', conversationId)
  if (args.sendBusyMessage) {
    const settings = await loadBotSettings(db, accountId)
    await engineSendText({
      accountId,
      userId: args.userId,
      conversationId,
      contactId: conv.contact_id,
      text: settings.busyMessage,
      aiGenerated: true,
    })
  }
}

/** `#pausar`: bot stays quiet on the thread until #bot. Stops reminders. */
export async function pauseBot(db: SupabaseClient, accountId: string, conversationId: string): Promise<void> {
  await db
    .from('conversations')
    .update({ ai_paused_until: MANUAL_ONLY_PAUSE, human_requested_at: null, handoff_reminders_sent: 0 })
    .eq('id', conversationId)
    .eq('account_id', accountId)
}

/** Cron tick: re-alert the admin for threads still waiting on a human. */
export async function runHandoffReminders(db: SupabaseClient): Promise<number> {
  const { data: pending } = await db
    .from('conversations')
    .select('id, account_id, contact_id, handoff_reminders_sent, handoff_last_alert_at')
    .not('human_requested_at', 'is', null)
    .limit(200)
  if (!pending || pending.length === 0) return 0

  const settingsCache = new Map<string, BotSettings>()
  let sent = 0
  for (const conv of pending) {
    let settings = settingsCache.get(conv.account_id)
    if (!settings) {
      settings = await loadBotSettings(db, conv.account_id)
      settingsCache.set(conv.account_id, settings)
    }
    if (conv.handoff_reminders_sent >= settings.reminderMax) continue
    const last = conv.handoff_last_alert_at ? new Date(conv.handoff_last_alert_at).getTime() : 0
    if (Date.now() - last < settings.reminderIntervalMinutes * 60_000) continue

    const next = conv.handoff_reminders_sent + 1
    // Claim the slot first so two overlapping ticks can't double-send.
    const { data: claimed } = await db
      .from('conversations')
      .update({ handoff_reminders_sent: next, handoff_last_alert_at: new Date().toISOString() })
      .eq('id', conv.id)
      .eq('handoff_reminders_sent', conv.handoff_reminders_sent)
      .select('id')
    if (!claimed || claimed.length === 0) continue
    await sendAlert(db, settings, conv, next)
    sent++
  }
  return sent
}
