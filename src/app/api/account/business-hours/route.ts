/**
 * Settings → Horário de atendimento (migration 076).
 *   GET → horário, fuso, feriados e limite (membros)
 *   PUT → salvar (gerente)
 */
import { NextResponse } from "next/server";
import { getCurrentAccount, requireRole, toErrorResponse } from "@/lib/auth/account";
import { normalizeBusinessHours } from "@/lib/response-time/business-time";
import { RESPONSE_SETTINGS_COLUMNS, settingsFromAccountRow } from "@/lib/response-time/late";

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function validTimezone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export async function GET() {
  try {
    const { supabase, accountId } = await getCurrentAccount();
    const { data, error } = await supabase
      .from("accounts")
      .select(RESPONSE_SETTINGS_COLUMNS)
      .eq("id", accountId)
      .maybeSingle();
    if (error) throw error;
    const s = settingsFromAccountRow(data);
    return NextResponse.json({
      hours: s.calendar.hours,
      timezone: s.calendar.timezone,
      holidays: s.calendar.holidays,
      limit_minutes: s.limitMinutes,
      on: s.on,
    });
  } catch (err) {
    return toErrorResponse(err);
  }
}

export async function PUT(request: Request) {
  try {
    const { supabase, accountId } = await requireRole("admin");
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;

    const hours = normalizeBusinessHours(body.hours);
    const anyOpen = hours && Object.values(hours).some((r) => r.length > 0);
    if (!hours || !anyOpen) {
      return NextResponse.json(
        { error: "Horário inválido: use HH:MM (00:00 a 23:59), fim depois do início, sem sobreposição e pelo menos um dia aberto." },
        { status: 400 },
      );
    }
    const timezone = typeof body.timezone === "string" ? body.timezone : "";
    if (!validTimezone(timezone)) {
      return NextResponse.json({ error: "Fuso horário inválido." }, { status: 400 });
    }
    const holidaysRaw = Array.isArray(body.holidays) ? body.holidays : [];
    const holidays = [...new Set(holidaysRaw.filter((d): d is string => typeof d === "string" && ISO_DATE.test(d)))].sort();
    if (holidays.length > 200) {
      return NextResponse.json({ error: "Máximo de 200 feriados." }, { status: 400 });
    }
    const limit = Number(body.limit_minutes);
    if (!Number.isInteger(limit) || limit < 1 || limit > 1440) {
      return NextResponse.json({ error: "Limite deve ser de 1 a 1440 minutos." }, { status: 400 });
    }

    const { error } = await supabase
      .from("accounts")
      .update({
        business_hours: hours,
        business_timezone: timezone,
        business_holidays: holidays,
        response_limit_minutes: limit,
        response_sla_on: body.on !== false,
      })
      .eq("id", accountId);
    if (error) throw error;
    return NextResponse.json({ ok: true });
  } catch (err) {
    return toErrorResponse(err);
  }
}
