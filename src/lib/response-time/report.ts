import { businessSeconds, type BusinessCalendar } from './business-time'

export interface WaitRow {
  id: string
  agent_id: string | null
  reason: 'assigned' | 'human_requested' | 'customer'
  started_at: string
  answered_at: string | null
}

export interface ScoredWait extends WaitRow {
  seconds: number
  late: boolean
  open: boolean
}

export interface AgentStats {
  agentId: string | null
  /** Envios: atendidos + aguardando. */
  waits: number
  answered: number
  avgSeconds: number | null
  medianSeconds: number | null
  /** % dos atendidos com tempo ≤ meta. */
  onTimePct: number | null
  worstSeconds: number | null
  openNow: number
  lateNow: number
}

export function scoreWaits(rows: WaitRow[], cal: BusinessCalendar, limitMinutes: number, now: Date): ScoredWait[] {
  return rows.map((r) => {
    const seconds = businessSeconds(r.started_at, r.answered_at ?? now, cal)
    return { ...r, seconds, open: !r.answered_at, late: seconds > limitMinutes * 60 }
  })
}

function median(xs: number[]): number | null {
  if (xs.length === 0) return null
  const s = [...xs].sort((a, b) => a - b)
  const m = Math.floor(s.length / 2)
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2)
}

function stats(agentId: string | null, list: ScoredWait[]): AgentStats {
  const answered = list.filter((w) => !w.open)
  const secs = answered.map((w) => w.seconds)
  const open = list.filter((w) => w.open)
  return {
    agentId,
    waits: list.length,
    answered: answered.length,
    avgSeconds: secs.length ? Math.round(secs.reduce((a, b) => a + b, 0) / secs.length) : null,
    medianSeconds: median(secs),
    onTimePct: answered.length ? Math.round((answered.filter((w) => !w.late).length / answered.length) * 100) : null,
    worstSeconds: list.length ? Math.max(...list.map((w) => w.seconds)) : null,
    openNow: open.length,
    lateNow: open.filter((w) => w.late).length,
  }
}

/** Per-seller stats (spec §8). */
export function aggregateByAgent(scored: ScoredWait[]): AgentStats[] {
  const groups = new Map<string | null, ScoredWait[]>()
  for (const w of scored) groups.set(w.agent_id, [...(groups.get(w.agent_id) ?? []), w])
  return [...groups].map(([id, list]) => stats(id, list)).sort((a, b) => b.waits - a.waits)
}

/** Whole-team line under the table. */
export function teamTotals(scored: ScoredWait[]): AgentStats {
  return stats(null, scored)
}

export function formatMinutes(seconds: number | null): string {
  if (seconds === null) return '—'
  const m = Math.round(seconds / 60)
  if (m < 60) return `${m} min`
  const h = Math.floor(m / 60)
  return `${h}h${String(m % 60).padStart(2, '0')}`
}

function csvCell(v: string | number | null): string {
  const s = v === null ? '' : String(v)
  return /[",;\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

export function toCsv(header: string[], rows: (string | number | null)[][]): string {
  return [header, ...rows].map((r) => r.map(csvCell).join(';')).join('\n')
}
