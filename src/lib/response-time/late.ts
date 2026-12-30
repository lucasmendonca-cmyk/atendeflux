/**
 * Cron tick: marks open response waits that passed the account's limit
 * (in business minutes) as late and notifies the managers once.
 */
import type { SupabaseClient } from '@supabase/supabase-js'
import {
  businessSeconds,
  DEFAULT_BUSINESS_HOURS,
  normalizeBusinessHours,
  type BusinessCalendar,
} from './business-time'

export interface ResponseSettings {
  calendar: BusinessCalendar
  limitMinutes: number
  /** Etiquetas e avisos ligados. */
  on: boolean
}

export function settingsFromAccountRow(row: {
  business_hours?: unknown
  business_timezone?: string | null
  business_holidays?: string[] | null
  response_limit_minutes?: number | null
  response_sla_on?: boolean | null
} | null): ResponseSettings {
  return {
    calendar: {
      hours: normalizeBusinessHours(row?.business_hours) ?? DEFAULT_BUSINESS_HOURS,
      timezone: row?.business_timezone || 'America/Sao_Paulo',
      holidays: row?.business_holidays ?? [],
    },
    limitMinutes: row?.response_limit_minutes ?? 15,
    on: row?.response_sla_on ?? true,
  }
}

export const RESPONSE_SETTINGS_COLUMNS =
  'business_hours, business_timezone, business_holidays, response_limit_minutes, response_sla_on'

interface OpenWait {
  id: string
  account_id: string
  conversation_id: string
  contact_id: string | null
  agent_id: string | null
  started_at: string
}

export async function runLateResponses(db: SupabaseClient, now: Date = new Date()): Promise<number> {
  const { data: open, error } = await db
    .from('response_waits')
    .select('id, account_id, conversation_id, contact_id, agent_id, started_at')
    .is('answered_at', null)
    .is('late_at', null)
    .order('started_at', { ascending: true })
    .limit(500)
  if (error || !open || open.length === 0) return 0

  const cache = new Map<string, ResponseSettings>()
  let flagged = 0
  for (const w of open as OpenWait[]) {
    let s = cache.get(w.account_id)
    if (!s) {
      const { data } = await db
        .from('accounts')
        .select(RESPONSE_SETTINGS_COLUMNS)
        .eq('id', w.account_id)
        .maybeSingle()
      s = settingsFromAccountRow(data)
      cache.set(w.account_id, s)
    }
    if (!s.on) continue
    if (businessSeconds(w.started_at, now, s.calendar) < s.limitMinutes * 60) continue

    const { data: claimed } = await db
      .from('response_waits')
      .update({ late_at: now.toISOString() })
      .eq('id', w.id)
      .is('late_at', null)
      .is('answered_at', null)
      .select('id')
    if (!claimed || claimed.length === 0) continue
    flagged++

    try {
      const [{ data: managers }, { data: contact }, { data: agent }] = await Promise.all([
        db.from('profiles').select('user_id').eq('account_id', w.account_id).in('account_role', ['owner', 'admin']),
        w.contact_id
          ? db.from('contacts').select('name, phone').eq('id', w.contact_id).maybeSingle()
          : Promise.resolve({ data: null }),
        w.agent_id
          ? db.from('profiles').select('full_name').eq('user_id', w.agent_id).maybeSingle()
          : Promise.resolve({ data: null }),
      ])
      const who = (contact as { name?: string; phone?: string } | null)
      const contactName = who?.name || who?.phone || 'Cliente'
      const seller = (agent as { full_name?: string } | null)?.full_name || 'sem responsável'
      const elapsedMin = Math.floor(businessSeconds(w.started_at, now, s.calendar) / 60)
      const base = {
        account_id: w.account_id,
        type: 'response_late',
        conversation_id: w.conversation_id,
        contact_id: w.contact_id,
        actor_user_id: w.agent_id,
      }
      const rows = (managers ?? [])
        .filter((m) => m.user_id !== w.agent_id)
        .map((m) => ({
          ...base,
          user_id: m.user_id as string,
          title: '⏱ Vendedor não atendeu no prazo',
          body: `${seller} não atendeu ${contactName} em ${s.limitMinutes} min.`,
        }))
      if (w.agent_id) {
        rows.push({
          ...base,
          user_id: w.agent_id,
          title: '⏱ Atendimento atrasado',
          body: `${contactName} espera atendimento há ${elapsedMin} min (meta ${s.limitMinutes} min).`,
        })
      }
      if (rows.length) await db.from('notifications').insert(rows)
    } catch (err) {
      console.error('[response-time] notify failed', w.id, err instanceof Error ? err.message : err)
    }
  }
  return flagged
}
