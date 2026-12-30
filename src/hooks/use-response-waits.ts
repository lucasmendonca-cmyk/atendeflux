"use client";

import { useSyncExternalStore } from "react";
import { createClient } from "@/lib/supabase/client";
import { businessSeconds, isPaused, type BusinessCalendar } from "@/lib/response-time/business-time";

/**
 * Situação de tempo de resposta por conversa/contato (migration 076).
 * Um único poll compartilhado: dados a cada 60 s, relógio a cada 30 s.
 */
interface WaitLite {
  conversation_id: string;
  contact_id: string | null;
  started_at: string;
  answered_at: string | null;
  closed_reason: string | null;
  agent_id: string | null;
}

/** sellerName: vendedor responsável pela espera (null = sem vendedor). */
export type WaitState =
  | { open: true; elapsedMin: number; goalMin: number; late: boolean; lateMin: number; paused: boolean; sellerName: string | null }
  | { open: false; tookMin: number; goalMin: number; late: boolean; lateMin: number; sellerName: string | null };

interface Snapshot {
  on: boolean;
  calendar: BusinessCalendar | null;
  limit: number;
  byConversation: Map<string, WaitLite>;
  byContact: Map<string, WaitLite>;
  names: Map<string, string>;
  now: number;
}

const EMPTY: Snapshot = {
  on: false,
  calendar: null,
  limit: 15,
  byConversation: new Map(),
  byContact: new Map(),
  names: new Map(),
  now: 0,
};
let snapshot: Snapshot = EMPTY;
const listeners = new Set<() => void>();
let dataTimer: ReturnType<typeof setInterval> | null = null;
let tickTimer: ReturnType<typeof setInterval> | null = null;

const emit = () => listeners.forEach((l) => l());

async function refresh() {
  try {
    const since = new Date(Date.now() - 7 * 86_400_000).toISOString();
    const supabase = createClient();
    const [settings, waits, profiles] = await Promise.all([
      fetch("/api/account/business-hours", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)),
      supabase
        .from("response_waits")
        .select("conversation_id, contact_id, started_at, answered_at, closed_reason, agent_id")
        .or(`answered_at.is.null,started_at.gte.${since}`)
        .order("started_at", { ascending: true })
        .limit(2000),
      supabase.from("profiles").select("user_id, full_name, email"),
    ]);
    if (waits.error) return;
    const byConversation = new Map<string, WaitLite>();
    const byContact = new Map<string, WaitLite>();
    // Ascending order → the latest wait per key wins.
    for (const w of (waits.data ?? []) as WaitLite[]) {
      byConversation.set(w.conversation_id, w);
      if (w.contact_id) byContact.set(w.contact_id, w);
    }
    snapshot = {
      on: settings?.on !== false && !!settings,
      calendar: settings
        ? { hours: settings.hours, timezone: settings.timezone, holidays: settings.holidays }
        : null,
      limit: settings?.limit_minutes ?? 15,
      byConversation,
      byContact,
      names: new Map(
        ((profiles.data ?? []) as { user_id: string; full_name: string | null; email: string | null }[]).map((p) => [
          p.user_id,
          p.full_name?.trim() || p.email || "—",
        ]),
      ),
      now: Date.now(),
    };
    emit();
  } catch {
    // keep the last snapshot
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (listeners.size === 1) {
    void refresh();
    dataTimer = setInterval(refresh, 60_000);
    tickTimer = setInterval(() => {
      snapshot = { ...snapshot, now: Date.now() };
      emit();
    }, 30_000);
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      if (dataTimer) clearInterval(dataTimer);
      if (tickTimer) clearInterval(tickTimer);
      dataTimer = tickTimer = null;
    }
  };
}

export function stateOf(w: WaitLite | undefined, s: Snapshot): WaitState | null {
  if (!w || !s.on || !s.calendar) return null;
  // Encerrada sem resposta (conversa fechada / card ganho ou perdido): sem etiqueta.
  if (w.closed_reason) return null;
  const goal = s.limit * 60;
  const sellerName = w.agent_id ? s.names.get(w.agent_id) ?? "—" : null;
  if (w.answered_at) {
    const took = businessSeconds(w.started_at, w.answered_at, s.calendar);
    return {
      open: false,
      tookMin: Math.round(took / 60),
      goalMin: s.limit,
      late: took > goal,
      lateMin: Math.max(0, Math.round((took - goal) / 60)),
      sellerName,
    };
  }
  const now = new Date(s.now || Date.now());
  const elapsed = businessSeconds(w.started_at, now, s.calendar);
  return {
    open: true,
    elapsedMin: Math.floor(elapsed / 60),
    goalMin: s.limit,
    late: elapsed > goal,
    lateMin: Math.max(0, Math.floor((elapsed - goal) / 60)),
    paused: isPaused(now, s.calendar),
    sellerName,
  };
}

export function useResponseWaits() {
  const s = useSyncExternalStore(subscribe, () => snapshot, () => EMPTY);
  return {
    on: s.on,
    forConversation: (id: string | null | undefined) => (id ? stateOf(s.byConversation.get(id), s) : null),
    forContact: (id: string | null | undefined) => (id ? stateOf(s.byContact.get(id), s) : null),
  };
}
