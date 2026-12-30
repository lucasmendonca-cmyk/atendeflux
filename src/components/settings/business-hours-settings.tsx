'use client';

import { useEffect, useState } from 'react';
import { CalendarPlus, Loader2, Plus, Trash2, Volume2, X } from 'lucide-react';
import { toast } from 'sonner';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useAuth } from '@/hooks/use-auth';
import { DEFAULT_BUSINESS_HOURS, type BusinessHours } from '@/lib/response-time/business-time';
import { brazilNationalHolidays } from '@/lib/response-time/holidays-br';
import { playLateBeep } from '@/lib/response-time/beep';

const DAYS = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
const ORDER = [1, 2, 3, 4, 5, 6, 0];
const TIMEZONES = [
  'America/Sao_Paulo',
  'America/Manaus',
  'America/Cuiaba',
  'America/Belem',
  'America/Fortaleza',
  'America/Recife',
  'America/Bahia',
  'America/Porto_Velho',
  'America/Rio_Branco',
  'America/Noronha',
];

/**
 * Settings → Horário de atendimento (migration 076): company hours used
 * to count the seller's response time in business minutes, plus the
 * limit that flags a wait as "Atrasado".
 */
export function BusinessHoursSettings() {
  const { canEditSettings } = useAuth();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [hours, setHours] = useState<BusinessHours>(DEFAULT_BUSINESS_HOURS);
  const [timezone, setTimezone] = useState('America/Sao_Paulo');
  const [holidays, setHolidays] = useState<string[]>([]);
  const [limit, setLimit] = useState('15');
  const [newHoliday, setNewHoliday] = useState('');
  const [on, setOn] = useState(true);

  useEffect(() => {
    fetch('/api/account/business-hours', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!d) return;
        setHours(d.hours);
        setTimezone(d.timezone);
        setHolidays(d.holidays ?? []);
        setLimit(String(d.limit_minutes));
        setOn(d.on !== false);
      })
      .finally(() => setLoading(false));
  }, []);

  const setDay = (day: number, ranges: [string, string][]) =>
    setHours((h) => ({ ...h, [String(day)]: ranges }));

  function addHolidays(list: string[]) {
    setHolidays((cur) => [...new Set([...cur, ...list])].sort());
  }

  async function save() {
    setSaving(true);
    try {
      const res = await fetch('/api/account/business-hours', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ hours, timezone, holidays, limit_minutes: Number(limit), on }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(j?.error ?? 'Não foi possível salvar.');
        return;
      }
      toast.success('Horário de atendimento salvo');
    } catch {
      toast.error('Não foi possível salvar.');
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center py-12">
        <Loader2 className="size-6 animate-spin text-primary" />
      </div>
    );
  }

  const disabled = !canEditSettings;
  const nextYear = new Date().getFullYear() + 1;
  const thisYear = new Date().getFullYear();

  return (
    <section className="max-w-3xl space-y-6 animate-in fade-in-50 duration-200">
      <Card>
        <CardHeader>
          <CardTitle>Horário de atendimento</CardTitle>
          <CardDescription>
            O tempo de resposta dos vendedores só conta dentro deste horário. Fora dele, em feriados e enquanto o
            bot está atendendo, o relógio fica parado.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {ORDER.map((day) => {
            const ranges = hours[String(day)] ?? [];
            const open = ranges.length > 0;
            return (
              <div key={day} className="flex flex-wrap items-center gap-2 border-b border-border pb-3 last:border-0">
                <label className="flex w-32 items-center gap-2 text-sm font-medium text-foreground">
                  <input
                    type="checkbox"
                    checked={open}
                    disabled={disabled}
                    onChange={(e) => setDay(day, e.target.checked ? [['08:00', '18:00']] : [])}
                    className="size-4 accent-[var(--primary)]"
                  />
                  {DAYS[day]}
                </label>
                {!open && <span className="text-sm text-muted-foreground">Fechado</span>}
                {ranges.map(([a, b], i) => (
                  <div key={i} className="flex items-center gap-1">
                    <Input
                      inputMode="numeric"
                      placeholder="08:00"
                      maxLength={5}
                      value={a}
                      disabled={disabled}
                      onChange={(e) =>
                        setDay(day, ranges.map((r, j) => (j === i ? [e.target.value, r[1]] : r)) as [string, string][])
                      }
                      className="h-8 w-20 text-center"
                    />
                    <span className="text-xs text-muted-foreground">até</span>
                    <Input
                      inputMode="numeric"
                      placeholder="18:00"
                      maxLength={5}
                      value={b}
                      disabled={disabled}
                      onChange={(e) =>
                        setDay(day, ranges.map((r, j) => (j === i ? [r[0], e.target.value] : r)) as [string, string][])
                      }
                      className="h-8 w-20 text-center"
                    />
                    {ranges.length > 1 && !disabled && (
                      <button
                        type="button"
                        aria-label="Remover intervalo"
                        onClick={() => setDay(day, ranges.filter((_, j) => j !== i))}
                        className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                      >
                        <X className="size-3.5" />
                      </button>
                    )}
                  </div>
                ))}
                {open && ranges.length < 3 && !disabled && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setDay(day, [...ranges, ['13:00', '18:00']])}
                  >
                    <Plus className="size-3.5" />
                    Intervalo
                  </Button>
                )}
              </div>
            );
          })}
          <p className="text-xs text-muted-foreground">
            Para ter almoço, use dois intervalos no dia (ex.: 08:00 até 12:00 e 13:00 até 18:00).
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Meta e fuso</CardTitle>
          <CardDescription>
            Passou da meta sem resposta, a conversa e o card ficam marcados como “Atrasado”, e o vendedor e os
            gerentes são avisados (uma vez por espera). Desligado, as esperas continuam no relatório.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <label className="flex items-center gap-2 text-sm font-medium text-foreground sm:col-span-2">
            <input
              type="checkbox"
              checked={on}
              disabled={disabled}
              onChange={(e) => setOn(e.target.checked)}
              className="size-4 accent-[var(--primary)]"
            />
            Ligar o controle (etiquetas, “Atrasado” e avisos)
            <Button type="button" variant="ghost" size="sm" className="ml-auto" onClick={playLateBeep}>
              <Volume2 className="size-3.5" />
              Ouvir o alerta
            </Button>
          </label>
          <div className="grid gap-1.5">
            <Label>Meta (minutos úteis)</Label>
            <Input
              type="number"
              min={1}
              max={1440}
              value={limit}
              disabled={disabled}
              onChange={(e) => setLimit(e.target.value)}
            />
          </div>
          <div className="grid gap-1.5">
            <Label>Fuso horário</Label>
            <select
              value={timezone}
              disabled={disabled}
              onChange={(e) => setTimezone(e.target.value)}
              className="h-9 rounded-lg border border-border bg-muted px-2.5 text-sm text-foreground outline-none focus:border-primary"
            >
              {[...new Set([timezone, ...TIMEZONES])].map((tz) => (
                <option key={tz} value={tz}>
                  {tz.replace('America/', '').replace('_', ' ')}
                </option>
              ))}
            </select>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Feriados</CardTitle>
          <CardDescription>Dias em que o relógio não corre.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {!disabled && (
            <div className="flex flex-wrap items-center gap-2">
              <Input
                type="date"
                value={newHoliday}
                onChange={(e) => setNewHoliday(e.target.value)}
                className="h-8 w-40"
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={!newHoliday}
                onClick={() => {
                  addHolidays([newHoliday]);
                  setNewHoliday('');
                }}
              >
                <Plus className="size-3.5" />
                Adicionar
              </Button>
              <Button type="button" variant="ghost" size="sm" onClick={() => addHolidays(brazilNationalHolidays(thisYear))}>
                <CalendarPlus className="size-3.5" />
                Nacionais {thisYear}
              </Button>
              <Button type="button" variant="ghost" size="sm" onClick={() => addHolidays(brazilNationalHolidays(nextYear))}>
                <CalendarPlus className="size-3.5" />
                Nacionais {nextYear}
              </Button>
            </div>
          )}
          {holidays.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nenhum feriado cadastrado.</p>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {holidays.map((d) => (
                <span
                  key={d}
                  className="inline-flex items-center gap-1 rounded-full bg-muted px-2.5 py-0.5 text-xs text-foreground"
                >
                  {d.split('-').reverse().join('/')}
                  {!disabled && (
                    <button
                      type="button"
                      aria-label={`Remover ${d}`}
                      onClick={() => setHolidays((cur) => cur.filter((x) => x !== d))}
                      className="text-muted-foreground hover:text-foreground"
                    >
                      <Trash2 className="size-3" />
                    </button>
                  )}
                </span>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {!disabled && (
        <div className="flex justify-end">
          <Button onClick={save} disabled={saving}>
            {saving && <Loader2 className="size-4 animate-spin" />}
            Salvar
          </Button>
        </div>
      )}
    </section>
  );
}
