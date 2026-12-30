/** Feriados nacionais do Brasil (inclui Carnaval e Corpus Christi, pontos facultativos usuais). */
function easter(year: number): Date {
  const a = year % 19
  const b = Math.floor(year / 100)
  const c = year % 100
  const d = Math.floor(b / 4)
  const e = b % 4
  const f = Math.floor((b + 8) / 25)
  const g = Math.floor((b - f + 1) / 3)
  const h = (19 * a + b - d - g + 15) % 30
  const i = Math.floor(c / 4)
  const k = c % 4
  const l = (32 + 2 * e + 2 * i - h - k) % 7
  const m = Math.floor((a + 11 * h + 22 * l) / 451)
  const month = Math.floor((h + l - 7 * m + 114) / 31)
  const day = ((h + l - 7 * m + 114) % 31) + 1
  return new Date(Date.UTC(year, month - 1, day))
}

const iso = (d: Date) => d.toISOString().slice(0, 10)
const shift = (d: Date, days: number) => new Date(d.getTime() + days * 86_400_000)

export function brazilNationalHolidays(year: number): string[] {
  const e = easter(year)
  const fixed = ['01-01', '04-21', '05-01', '09-07', '10-12', '11-02', '11-15', '11-20', '12-25'].map(
    (md) => `${year}-${md}`,
  )
  return [...fixed, iso(shift(e, -48)), iso(shift(e, -47)), iso(shift(e, -2)), iso(shift(e, 60))].sort()
}
