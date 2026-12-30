import type { SupabaseClient } from '@supabase/supabase-js'
import { decrypt } from '@/lib/whatsapp/encryption'
import type { FallbackProvider } from '@/lib/ai/generate'

/** Per-account bot settings (migration 071), decrypted and defaulted. */
export interface BotSettings {
  fallbackEnabled: boolean
  fallbackBaseUrl: string | null
  fallbackModel: string | null
  fallbackApiKey: string | null
  adminPhone: string | null
  humanIdleMinutes: number
  reminderIntervalMinutes: number
  reminderMax: number
  handoffAlertTemplate: string
  handoffCustomerMessage: string
  busyMessage: string
  kanbanEnabled: boolean
  /** Keep answering after the conversation is assigned to a person (073). */
  replyWhenAssigned: boolean
  defaultPipelineId: string | null
  allowedStageIds: string[]
}

export const BOT_SETTINGS_DEFAULTS: BotSettings = {
  fallbackEnabled: false,
  fallbackBaseUrl: null,
  fallbackModel: null,
  fallbackApiKey: null,
  adminPhone: null,
  humanIdleMinutes: 30,
  reminderIntervalMinutes: 10,
  reminderMax: 5,
  handoffAlertTemplate: '🙋 {nome} quer falar com um humano',
  handoffCustomerMessage: 'Certo! Vou chamar um atendente, só um instante 🙂',
  busyMessage:
    'No momento todos os atendentes estão ocupados 🙏 Posso ir tirando suas dúvidas por aqui, e assim que possível um atendente entra na conversa.',
  kanbanEnabled: true,
  replyWhenAssigned: true,
  defaultPipelineId: null,
  allowedStageIds: [],
}

export const BOT_SETTINGS_COLUMNS =
  'fallback_enabled, fallback_base_url, fallback_model, fallback_api_key, admin_phone, human_idle_minutes, reminder_interval_minutes, reminder_max, handoff_alert_template, handoff_customer_message, busy_message, kanban_enabled, reply_when_assigned, default_pipeline_id, allowed_stage_ids'

export interface BotSettingsRow {
  fallback_enabled: boolean
  fallback_base_url: string | null
  fallback_model: string | null
  fallback_api_key: string | null
  admin_phone: string | null
  human_idle_minutes: number
  reminder_interval_minutes: number
  reminder_max: number
  handoff_alert_template: string
  handoff_customer_message: string
  busy_message: string
  kanban_enabled: boolean
  reply_when_assigned?: boolean | null
  default_pipeline_id: string | null
  allowed_stage_ids: string[] | null
}

export function rowToBotSettings(row: BotSettingsRow | null): BotSettings {
  if (!row) return { ...BOT_SETTINGS_DEFAULTS }
  let fallbackApiKey: string | null = null
  if (row.fallback_api_key) {
    try {
      fallbackApiKey = decrypt(row.fallback_api_key)
    } catch {
      console.error('[bot] fallback API key could not be decrypted — check ENCRYPTION_KEY')
    }
  }
  return {
    fallbackEnabled: row.fallback_enabled,
    fallbackBaseUrl: row.fallback_base_url,
    fallbackModel: row.fallback_model,
    fallbackApiKey,
    adminPhone: row.admin_phone,
    humanIdleMinutes: row.human_idle_minutes,
    reminderIntervalMinutes: row.reminder_interval_minutes,
    reminderMax: row.reminder_max,
    handoffAlertTemplate: row.handoff_alert_template,
    handoffCustomerMessage: row.handoff_customer_message,
    busyMessage: row.busy_message,
    kanbanEnabled: row.kanban_enabled,
    replyWhenAssigned: row.reply_when_assigned !== false,
    defaultPipelineId: row.default_pipeline_id,
    allowedStageIds: row.allowed_stage_ids ?? [],
  }
}

export async function loadBotSettings(db: SupabaseClient, accountId: string): Promise<BotSettings> {
  const { data, error } = await db
    .from('bot_settings')
    .select(BOT_SETTINGS_COLUMNS)
    .eq('account_id', accountId)
    .maybeSingle()
  if (error) {
    // Table missing (migration 071 not applied) → behave like defaults.
    console.warn('[bot] could not load bot_settings, using defaults:', error.message)
    return { ...BOT_SETTINGS_DEFAULTS }
  }
  return rowToBotSettings(data as BotSettingsRow | null)
}

/** The secondary AI ready for `generateReply`, or null when off/incomplete. */
export function fallbackProvider(s: BotSettings): FallbackProvider | null {
  return s.fallbackEnabled && s.fallbackBaseUrl && s.fallbackModel
    ? { baseUrl: s.fallbackBaseUrl, model: s.fallbackModel, apiKey: s.fallbackApiKey }
    : null
}

/** Fill `{nome}` / `{telefone}` placeholders. */
export function fillTemplate(template: string, vars: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (m, key: string) => vars[key] ?? m)
}
