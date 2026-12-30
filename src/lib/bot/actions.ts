/**
 * Bot actions — how the auto-reply model moves the Kanban and tags
 * contacts without native tool calling (works the same on Gemini,
 * OpenAI, Anthropic and small local Ollama models).
 *
 * The model appends control lines to its reply:
 *   [[ETAPA: Proposta]]      move (or create) the contact's deal to that stage
 *   [[TAG: cliente quente]]  add an existing tag to the contact
 * They are stripped before the reply is sent.
 */
import type { SupabaseClient } from '@supabase/supabase-js'
import { addContactTagIfAbsent } from '@/lib/contacts/tag-write'
import type { BotSettings } from './settings'

export interface BotAction {
  kind: 'stage' | 'tag'
  value: string
}

const ACTION_RE = /\[\[\s*(ETAPA|STAGE|TAG)\s*:\s*([^\]\n]{1,80}?)\s*\]\]/gi

export function parseBotActions(raw: string): { text: string; actions: BotAction[] } {
  const actions: BotAction[] = []
  const text = raw
    .replace(ACTION_RE, (_m, kind: string, value: string) => {
      const k = kind.toUpperCase()
      actions.push({ kind: k === 'TAG' ? 'tag' : 'stage', value: value.trim() })
      return ''
    })
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  return { text, actions }
}

export interface StageOption {
  id: string
  name: string
  pipelineId: string
}

function norm(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase()
}

/** Stages the bot may move deals into, in board order. */
export async function loadAllowedStages(
  db: SupabaseClient,
  accountId: string,
  settings: BotSettings,
): Promise<StageOption[]> {
  let pipelineId = settings.defaultPipelineId
  if (!pipelineId) {
    const { data } = await db
      .from('pipelines')
      .select('id')
      .eq('account_id', accountId)
      .order('created_at', { ascending: true })
      .limit(1)
    pipelineId = data?.[0]?.id ?? null
  }
  if (!pipelineId) return []
  const { data: stages } = await db
    .from('pipeline_stages')
    .select('id, name, pipeline_id, position')
    .eq('pipeline_id', pipelineId)
    .order('position', { ascending: true })
  const all = (stages ?? []).map((s: { id: string; name: string; pipeline_id: string }) => ({
    id: s.id,
    name: s.name,
    pipelineId: s.pipeline_id,
  }))
  if (settings.allowedStageIds.length === 0) return all
  const allowed = new Set(settings.allowedStageIds)
  return all.filter((s) => allowed.has(s.id))
}

export async function loadTagNames(db: SupabaseClient, accountId: string): Promise<string[]> {
  const { data } = await db.from('tags').select('name').eq('account_id', accountId).limit(100)
  return (data ?? []).map((t: { name: string }) => t.name)
}

/** Prompt section that teaches the action syntax. */
export function botActionsPrompt(stages: StageOption[], tags: string[]): string | null {
  const parts: string[] = []
  if (stages.length > 0) {
    parts.push(
      'Sales board (Kanban). When the conversation clearly shows the customer has reached a stage, add on its own line at the very end of your reply: ' +
        '[[ETAPA: <exact stage name>]]. Use only these stage names, in this order: ' +
        stages.map((s) => `"${s.name}"`).join(', ') +
        '. Only move forward when it is clear; never mention the board to the customer.',
    )
  }
  if (tags.length > 0) {
    parts.push(
      'Contact tags. To label the customer, add on its own line at the end: [[TAG: <exact tag name>]]. Available tags: ' +
        tags.map((t) => `"${t}"`).join(', ') +
        '.',
    )
  }
  if (parts.length === 0) return null
  parts.push('Follow the business instructions above about when to use these. These control lines are removed before sending.')
  return parts.join('\n')
}

export interface ExecuteActionsArgs {
  db: SupabaseClient
  accountId: string
  userId: string
  contactId: string
  contactName: string
  conversationId: string
  stages: StageOption[]
  actions: BotAction[]
  defaultCurrency?: string
}

/** Apply the parsed actions. Never throws; returns human-readable log lines. */
export async function executeBotActions(args: ExecuteActionsArgs): Promise<string[]> {
  const log: string[] = []
  for (const action of args.actions) {
    try {
      if (action.kind === 'stage') log.push(await moveStage(args, action.value))
      else log.push(await addTag(args, action.value))
    } catch (err) {
      log.push(`falhou ${action.kind} "${action.value}": ${err instanceof Error ? err.message : err}`)
    }
  }
  if (log.length > 0) {
    await args.db.from('contact_notes').insert({
      account_id: args.accountId,
      contact_id: args.contactId,
      user_id: args.userId,
      note_text: `🤖 Bot: ${log.join(' · ')}`,
    })
  }
  return log
}

async function moveStage(args: ExecuteActionsArgs, name: string): Promise<string> {
  const target = args.stages.find((s) => norm(s.name) === norm(name))
  if (!target) return `etapa "${name}" não permitida/inexistente`

  const { data: deals } = await args.db
    .from('deals')
    .select('id, stage_id')
    .eq('account_id', args.accountId)
    .eq('contact_id', args.contactId)
    .eq('pipeline_id', target.pipelineId)
    .eq('status', 'open')
    .order('created_at', { ascending: false })
    .limit(1)
  const deal = deals?.[0]

  if (deal) {
    if (deal.stage_id === target.id) return `já está em "${target.name}"`
    const { error } = await args.db
      .from('deals')
      .update({ stage_id: target.id, updated_at: new Date().toISOString() })
      .eq('id', deal.id)
      .eq('account_id', args.accountId)
    if (error) throw new Error(error.message)
    return `moveu o card para "${target.name}"`
  }

  let currency = args.defaultCurrency
  if (!currency) {
    const { data: acct } = await args.db
      .from('accounts')
      .select('default_currency')
      .eq('id', args.accountId)
      .maybeSingle()
    currency = acct?.default_currency ?? 'BRL'
  }
  const { error } = await args.db.from('deals').insert({
    account_id: args.accountId,
    user_id: args.userId,
    pipeline_id: target.pipelineId,
    stage_id: target.id,
    contact_id: args.contactId,
    conversation_id: args.conversationId,
    title: args.contactName || 'Novo lead',
    value: 0,
    currency,
    status: 'open',
  })
  if (error) throw new Error(error.message)
  return `criou card em "${target.name}"`
}

async function addTag(args: ExecuteActionsArgs, name: string): Promise<string> {
  const { data: tags } = await args.db
    .from('tags')
    .select('id, name')
    .eq('account_id', args.accountId)
  const tag = (tags ?? []).find((t: { name: string }) => norm(t.name) === norm(name))
  if (!tag) return `tag "${name}" não existe`
  const added = await addContactTagIfAbsent(args.db, {
    accountId: args.accountId,
    contactId: args.contactId,
    tagId: tag.id,
  })
  return added ? `adicionou a tag "${tag.name}"` : `já tinha a tag "${tag.name}"`
}
