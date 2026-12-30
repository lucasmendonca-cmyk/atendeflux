/**
 * Customer-card reminders (migration 074): contact notes with a
 * `remind_at`. Each cron tick fires the due ones once: an in-app
 * notification for the author + a WhatsApp to the owner's main number.
 */
import type { SupabaseClient } from '@supabase/supabase-js'
import { digitsOnly } from '@/lib/evolution/client'
import { loadBotSettings, type BotSettings } from './settings'
import { sendAdminMessage } from './handoff'

const TZ = process.env.APP_TIMEZONE || 'America/Sao_Paulo'

export function formatReminderWhen(iso: string): string {
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone: TZ,
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(iso))
}

export function buildReminderText(args: {
  note: string
  contactName: string
  phone: string
  remindAt: string
  link?: string | null
}): string {
  const lines = [
    `⏰ Lembrete (${formatReminderWhen(args.remindAt)}): ${args.note}`,
    `Cliente: ${args.contactName}`,
  ]
  if (args.phone) lines.push(`wa.me/${args.phone}`)
  if (args.link) lines.push(args.link)
  return lines.join('\n')
}

interface DueNote {
  id: string
  account_id: string
  contact_id: string
  user_id: string
  note_text: string
  remind_at: string
}

export async function runDueReminders(db: SupabaseClient): Promise<number> {
  const nowIso = new Date().toISOString()
  const { data: due, error } = await db
    .from('contact_notes')
    .select('id, account_id, contact_id, user_id, note_text, remind_at')
    .lte('remind_at', nowIso)
    .is('reminded_at', null)
    .is('done_at', null)
    .order('remind_at', { ascending: true })
    .limit(100)
  if (error || !due || due.length === 0) return 0

  const settingsCache = new Map<string, BotSettings>()
  const site = (process.env.NEXT_PUBLIC_SITE_URL || '').replace(/\/+$/, '')
  let fired = 0

  for (const note of due as DueNote[]) {
    // Claim first so two ticks never fire the same reminder.
    const { data: claimed } = await db
      .from('contact_notes')
      .update({ reminded_at: nowIso })
      .eq('id', note.id)
      .is('reminded_at', null)
      .select('id')
    if (!claimed || claimed.length === 0) continue

    try {
      const [{ data: contact }, { data: convs }] = await Promise.all([
        db.from('contacts').select('name, phone').eq('id', note.contact_id).maybeSingle(),
        db
          .from('conversations')
          .select('id')
          .eq('contact_id', note.contact_id)
          .order('updated_at', { ascending: false })
          .limit(1),
      ])
      const contactName = contact?.name || contact?.phone || 'Cliente'
      const conversationId = (convs?.[0]?.id as string | undefined) ?? null

      await db.from('notifications').insert({
        account_id: note.account_id,
        user_id: note.user_id,
        type: 'reminder_due',
        contact_id: note.contact_id,
        conversation_id: conversationId,
        title: `Lembrete: ${contactName}`,
        body: note.note_text,
      })

      let settings = settingsCache.get(note.account_id)
      if (!settings) {
        settings = await loadBotSettings(db, note.account_id)
        settingsCache.set(note.account_id, settings)
      }
      if (settings.adminPhone) {
        const link = site && conversationId ? `${site}/inbox?c=${conversationId}` : null
        await sendAdminMessage(
          db,
          settings,
          note.account_id,
          buildReminderText({
            note: note.note_text,
            contactName,
            phone: digitsOnly(contact?.phone ?? ''),
            remindAt: note.remind_at,
            link,
          }),
          conversationId ?? undefined,
        )
      }
      fired++
    } catch (err) {
      console.error('[reminders] failed for note', note.id, err instanceof Error ? err.message : err)
    }
  }
  return fired
}
