/**
 * Número curto por conversa para o canal do número principal (migration 079).
 * "#bot 2", "#pausar 2", "#2 texto" — sem precisar citar o alerta.
 */
import type { SupabaseClient } from '@supabase/supabase-js'

/** Menor inteiro ≥ 1 que não está em uso. */
export function smallestFree(used: Iterable<number>): number {
  const set = new Set(used)
  let n = 1
  while (set.has(n)) n++
  return n
}

/**
 * Dá (ou mantém) o número da conversa: o menor livre entre as conversas
 * que aguardam humano. Retorna null se não conseguir gravar.
 */
export async function assignAdminRef(
  db: SupabaseClient,
  accountId: string,
  conversationId: string,
): Promise<number | null> {
  try {
    const [{ data: cur }, { data: waiting }] = await Promise.all([
      db.from('conversations').select('admin_ref').eq('id', conversationId).eq('account_id', accountId).maybeSingle(),
      db
        .from('conversations')
        .select('id, admin_ref')
        .eq('account_id', accountId)
        .not('human_requested_at', 'is', null)
        .not('admin_ref', 'is', null)
        .neq('id', conversationId)
        .limit(200),
    ])
    const used = new Set((waiting ?? []).map((w) => w.admin_ref as number))
    const keep = cur?.admin_ref as number | null | undefined
    const n = keep && !used.has(keep) ? keep : smallestFree(used)
    const { error } = await db
      .from('conversations')
      .update({ admin_ref: n, admin_ref_at: new Date().toISOString() })
      .eq('id', conversationId)
      .eq('account_id', accountId)
    return error ? null : n
  } catch {
    return null
  }
}

/** Conversa com esse número (a atribuição mais recente). */
export async function findByAdminRef(
  db: SupabaseClient,
  accountId: string,
  ref: number,
): Promise<string | null> {
  const { data } = await db
    .from('conversations')
    .select('id')
    .eq('account_id', accountId)
    .eq('admin_ref', ref)
    .order('admin_ref_at', { ascending: false })
    .limit(1)
  return (data?.[0]?.id as string | undefined) ?? null
}

/** Lê o número já atribuído (para os lembretes). */
export async function readAdminRef(db: SupabaseClient, conversationId: string): Promise<number | null> {
  const { data } = await db.from('conversations').select('admin_ref').eq('id', conversationId).maybeSingle()
  return (data?.admin_ref as number | null | undefined) ?? null
}

export type AdminCommand =
  | { kind: 'relayRef'; ref: number; text: string }
  | { kind: 'cmd'; cmd: string; ref: number | null; all: boolean }
  | { kind: 'text' }

/** Interpreta a mensagem do número principal. */
export function parseAdminCommand(text: string): AdminCommand {
  const t = text.trim()
  const m = /^#(\d{1,4})(?:\s+([\s\S]*))?$/.exec(t)
  if (m) return { kind: 'relayRef', ref: Number(m[1]), text: (m[2] ?? '').trim() }
  if (!t.startsWith('#')) return { kind: 'text' }
  const [head, arg = ''] = t.split(/\s+/)
  const a = arg.toLowerCase().replace(/^#/, '')
  return {
    kind: 'cmd',
    cmd: head.toLowerCase(),
    ref: /^\d{1,4}$/.test(a) ? Number(a) : null,
    all: a === 'todos' || a === 'todas' || a === 'tudo' || a === 'all',
  }
}
