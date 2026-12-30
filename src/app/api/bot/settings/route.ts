/**
 * Bot settings (migration 071) for Settings → AI → "Bot WhatsApp".
 *   GET → settings + pipelines/stages for the picker
 *   PUT → save (admin)
 * The secondary AI lives in the same row but has its own route
 * (/api/ai/fallback), so saving here never touches it.
 */
import { NextResponse } from 'next/server'
import { getCurrentAccount, requireRole, toErrorResponse } from '@/lib/auth/account'
import { isEvolutionMode } from '@/lib/evolution/client'
import { BOT_SETTINGS_DEFAULTS } from '@/lib/bot/settings'

const COLUMNS =
  'admin_phone, human_idle_minutes, reminder_interval_minutes, reminder_max, handoff_alert_template, handoff_customer_message, busy_message, kanban_enabled, reply_when_assigned, default_pipeline_id, allowed_stage_ids'

function clampInt(v: unknown, min: number, max: number, dflt: number): number {
  const n = Math.floor(Number(v))
  if (!Number.isFinite(n)) return dflt
  return Math.min(max, Math.max(min, n))
}

function str(v: unknown, max = 2000): string | null {
  if (typeof v !== 'string') return null
  const t = v.trim()
  return t ? t.slice(0, max) : null
}

export async function GET() {
  try {
    const { supabase, accountId } = await getCurrentAccount()
    const [{ data: row }, { data: pipelines }] = await Promise.all([
      supabase.from('bot_settings').select(COLUMNS).eq('account_id', accountId).maybeSingle(),
      supabase
        .from('pipelines')
        .select('id, name, pipeline_stages(id, name, position)')
        .eq('account_id', accountId)
        .order('created_at', { ascending: true }),
    ])
    const d = BOT_SETTINGS_DEFAULTS
    const settings = row
      ? row
      : {
          admin_phone: d.adminPhone,
          human_idle_minutes: d.humanIdleMinutes,
          reminder_interval_minutes: d.reminderIntervalMinutes,
          reminder_max: d.reminderMax,
          handoff_alert_template: d.handoffAlertTemplate,
          handoff_customer_message: d.handoffCustomerMessage,
          busy_message: d.busyMessage,
          kanban_enabled: d.kanbanEnabled,
          reply_when_assigned: d.replyWhenAssigned,
          default_pipeline_id: d.defaultPipelineId,
          allowed_stage_ids: d.allowedStageIds,
        }
    return NextResponse.json({
      settings,
      evolution: isEvolutionMode(),
      pipelines: (pipelines ?? []).map((p) => ({
        id: p.id,
        name: p.name,
        stages: [...((p.pipeline_stages as { id: string; name: string; position: number }[]) ?? [])].sort(
          (a, b) => a.position - b.position,
        ),
      })),
    })
  } catch (err) {
    return toErrorResponse(err)
  }
}

export async function PUT(request: Request) {
  try {
    const { supabase, accountId } = await requireRole('admin')
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>

    const adminPhone = str(body.admin_phone, 32)?.replace(/\D/g, '') || null
    const stageIds = Array.isArray(body.allowed_stage_ids)
      ? body.allowed_stage_ids.filter((x): x is string => typeof x === 'string').slice(0, 100)
      : []

    const row: Record<string, unknown> = {
      account_id: accountId,
      admin_phone: adminPhone,
      human_idle_minutes: clampInt(body.human_idle_minutes, 0, 10080, 30),
      reminder_interval_minutes: clampInt(body.reminder_interval_minutes, 1, 1440, 10),
      reminder_max: clampInt(body.reminder_max, 0, 50, 5),
      handoff_alert_template: str(body.handoff_alert_template) ?? BOT_SETTINGS_DEFAULTS.handoffAlertTemplate,
      handoff_customer_message:
        str(body.handoff_customer_message) ?? BOT_SETTINGS_DEFAULTS.handoffCustomerMessage,
      busy_message: str(body.busy_message) ?? BOT_SETTINGS_DEFAULTS.busyMessage,
      kanban_enabled: body.kanban_enabled !== false,
      reply_when_assigned: body.reply_when_assigned !== false,
      default_pipeline_id: str(body.default_pipeline_id, 64),
      allowed_stage_ids: stageIds,
      updated_at: new Date().toISOString(),
    }

    const { error } = await supabase.from('bot_settings').upsert(row, { onConflict: 'account_id' })
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({ ok: true })
  } catch (err) {
    return toErrorResponse(err)
  }
}
