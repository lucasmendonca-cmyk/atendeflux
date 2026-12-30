/**
 * Minutos úteis entre dois instantes, no horário de atendimento da
 * empresa (accounts.business_hours / business_timezone /
 * business_holidays — migration 076).
 */

/** "HH:MM" pairs per weekday, keyed "0" (domingo) … "6" (sábado). */
export type BusinessHours = Record<string, [string, string][]>

export interface BusinessCalendar {
  hours: BusinessHours
  timezone: string
  /** ISO dates (YYYY-MM-DD) in the business timezone. */
  holidays: string[]
}

const WEEKDAY: [string, string][] = [
  ['08:00', '12:00'],
  ['13:00', '18:00'],
]

/** Seg–sex 08–18 com almoço 12–13, sábado 08–12, domingo fechado. */
export const DEFAULT_BUSINESS_HOURS: BusinessHours = {
  '0': [],
  '1': WEEKDAY,
  '2': WEEKDAY,
  '3': WEEKDAY,
  '4': WEEKDAY,
  '5': WEEKDAY,
  '6': [['08:00', '12:00']],
}

/** True when `at` is outside business hours (the clock is stopped). */
export function isPaused(at: Date, cal: BusinessCalendar): boolean {
  return businessSeconds(new Date(at.getTime() - 60_000), at, cal) === 0
}

const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/

function toMinutes(hhmm: string): number | null {
  const m = HHMM.exec(hhmm)
  return m ? Number(m[1]) * 60 + Number(m[2]) : hhmm === '24:00' ? 1440 : null
}

/** Validate + normalize what comes from the settings form / DB. */
export function normalizeBusinessHours(raw: unknown): BusinessHours | null {
  if (!raw || typeof raw !== 'object') return null
  const out: BusinessHours = {}
  for (let d = 0; d < 7; d++) {
    const list = (raw as Record<string, unknown>)[String(d)]
    if (list === undefined) {
      out[String(d)] = []
      continue
    }
    if (!Array.isArray(list) || list.length > 4) return null
    const ranges: [string, string][] = []
    for (const r of list) {
      if (!Array.isArray(r) || r.length !== 2) return null
      const [a, b] = r as [unknown, unknown]
      if (typeof a !== 'string' || typeof b !== 'string') return null
      const am = toMinutes(a)
      const bm = toMinutes(b)
      if (am === null || bm === null || bm <= am) return null
      ranges.push([a, b])
    }
    ranges.sort((x, y) => (toMinutes(x[0]) ?? 0) - (toMinutes(y[0]) ?? 0))
    for (let i = 1; i < ranges.length; i++) {
      if ((toMinutes(ranges[i][0]) ?? 0) < (toMinutes(ranges[i - 1][1]) ?? 0)) return null
    }
    out[String(d)] = ranges
  }
  return out
}

/** Offset (ms) of `tz` at instant `utcMs`: local = utc + offset. */
function tzOffsetMs(utcMs: number, tz: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(new Date(utcMs))
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0)
  const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'))
  return asUtc - Math.floor(utcMs / 1000) * 1000
}

/** UTC instant of a wall-clock time in `tz`. */
function zonedToUtc(y: number, mo: number, d: number, minutes: number, tz: string): number {
  const guess = Date.UTC(y, mo, d, 0, minutes)
  const first = guess - tzOffsetMs(guess, tz)
  return guess - tzOffsetMs(first, tz)
}

function localDate(utcMs: number, tz: string): { y: number; mo: number; d: number } {
  const local = new Date(utcMs + tzOffsetMs(utcMs, tz))
  return { y: local.getUTCFullYear(), mo: local.getUTCMonth(), d: local.getUTCDate() }
}

/** Business seconds in [start, end). */
export function businessSeconds(start: Date | string, end: Date | string, cal: BusinessCalendar): number {
  const s = new Date(start).getTime()
  const e = new Date(end).getTime()
  if (!(e > s)) return 0
  const holidays = new Set(cal.holidays)
  let total = 0
  let { y, mo, d } = localDate(s, cal.timezone)
  // Walk local days; cap at ~400 days to stay cheap on bad data.
  for (let i = 0; i < 400; i++) {
    const dayStart = zonedToUtc(y, mo, d, 0, cal.timezone)
    if (dayStart >= e) break
    const iso = `${y}-${String(mo + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`
    const weekday = new Date(Date.UTC(y, mo, d)).getUTCDay()
    if (!holidays.has(iso)) {
      for (const [a, b] of cal.hours[String(weekday)] ?? []) {
        const from = zonedToUtc(y, mo, d, toMinutes(a) ?? 0, cal.timezone)
        const to = zonedToUtc(y, mo, d, toMinutes(b) ?? 0, cal.timezone)
        const lo = Math.max(from, s)
        const hi = Math.min(to, e)
        if (hi > lo) total += hi - lo
      }
    }
    const next = new Date(Date.UTC(y, mo, d + 1))
    y = next.getUTCFullYear()
    mo = next.getUTCMonth()
    d = next.getUTCDate()
  }
  return Math.round(total / 1000)
}
