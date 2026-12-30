"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronDown, Download, Loader2, Printer, RefreshCw, Settings2, X } from "lucide-react";
import { toast } from "sonner";
import { createClient } from "@/lib/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { useReportCompany } from "@/hooks/use-report-company";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import type { BusinessCalendar } from "@/lib/response-time/business-time";
import {
  aggregateByAgent,
  formatMinutes,
  scoreWaits,
  teamTotals,
  toCsv,
  type ScoredWait,
  type WaitRow,
} from "@/lib/response-time/report";
import { openReport } from "@/lib/report/print";

/**
 * Relatório "Tempo de atendimento" (migration 076, spec LMKANBAN §8).
 * Atendimento = primeira resposta humana. Todo tempo é tempo útil.
 */

const REASON: Record<WaitRow["reason"], string> = {
  assigned: "Lead atribuído",
  human_requested: "Pediu humano",
  customer: "Cliente escreveu",
};

type Period = "today" | "7" | "30" | "all";
const PERIODS: { id: Period; label: string }[] = [
  { id: "today", label: "Hoje" },
  { id: "7", label: "Últimos 7 dias" },
  { id: "30", label: "Últimos 30 dias" },
  { id: "all", label: "Tudo" },
];

const NO_CARD = "__none";

type Row = WaitRow & {
  conversation_id: string;
  contact_id: string | null;
  contact: { name: string | null; phone: string | null } | null;
};
type Scored = ScoredWait & Row;

function periodStart(p: Period): string | null {
  if (p === "all") return null;
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  if (p !== "today") d.setDate(d.getDate() - (Number(p) - 1));
  return d.toISOString();
}

const fmtDate = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

export default function ResponseTimesPage() {
  const { accountId } = useAuth();
  const router = useRouter();
  const { company, ready } = useReportCompany();
  const [period, setPeriod] = useState<Period>("7");
  // Filtros: vendedores (id ou "none") e etapas (id ou NO_CARD), OU em cada grupo.
  const [sellers, setSellers] = useState<string[]>([]);
  const [stageSel, setStageSel] = useState<string[]>([]);
  const [onlyLate, setOnlyLate] = useState(false);
  const [stages, setStages] = useState<{ id: string; name: string; pipeline: string }[]>([]);
  const [deals, setDeals] = useState<
    { contact_id: string | null; conversation_id: string | null; stage_id: string; status: string | null }[]
  >([]);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [names, setNames] = useState<Record<string, string>>({});
  const [cal, setCal] = useState<{ calendar: BusinessCalendar; limit: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => new Date());

  const load = useCallback(async () => {
    if (!accountId) return;
    setRows(null);
    const supabase = createClient();
    let q = supabase
      .from("response_waits")
      .select("id, conversation_id, contact_id, agent_id, reason, started_at, answered_at, contact:contacts(name, phone)")
      .is("closed_reason", null)
      .eq("account_id", accountId)
      .order("started_at", { ascending: false })
      .limit(5000);
    const start = periodStart(period);
    if (start) q = q.gte("started_at", start);
    const [waits, profiles, settings, dealRows, pipes] = await Promise.all([
      q,
      supabase.from("profiles").select("user_id, full_name, email").eq("account_id", accountId),
      fetch("/api/account/business-hours", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)),
      supabase.from("deals").select("contact_id, conversation_id, stage_id, status").eq("account_id", accountId),
      supabase
        .from("pipelines")
        .select("name, stages:pipeline_stages(id, name, position)")
        .eq("account_id", accountId)
        .order("created_at"),
    ]);
    if (waits.error) {
      setError(waits.error.message);
      return;
    }
    setError(null);
    setDeals((dealRows.data ?? []) as typeof deals);
    const st: { id: string; name: string; pipeline: string }[] = [];
    for (const pl of (pipes.data ?? []) as { name: string; stages: { id: string; name: string; position: number }[] }[]) {
      for (const x of [...(pl.stages ?? [])].sort((a, b) => a.position - b.position)) {
        st.push({ id: x.id, name: x.name, pipeline: pl.name });
      }
    }
    setStages(st);
    setNames(
      Object.fromEntries(
        (profiles.data ?? []).map((p) => [p.user_id as string, (p.full_name as string) || (p.email as string) || "—"]),
      ),
    );
    if (settings) {
      setCal({
        calendar: { hours: settings.hours, timezone: settings.timezone, holidays: settings.holidays },
        limit: settings.limit_minutes,
      });
    }
    setNow(new Date());
    setRows(
      (waits.data ?? []).map((w) => ({
        ...(w as unknown as Row),
        contact: (Array.isArray(w.contact) ? w.contact[0] : w.contact) ?? null,
      })),
    );
  }, [accountId, period]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const scored = useMemo(
    () => (rows && cal ? (scoreWaits(rows, cal.calendar, cal.limit, now) as Scored[]) : null),
    [rows, cal, now],
  );
  // Etapa atual do card ligado à conversa (ou ao contato), preferindo o aberto.
  const stageOf = useCallback(
    (w: Row): string | null => {
      const mine = deals.filter(
        (d) => d.conversation_id === w.conversation_id || (!!w.contact_id && d.contact_id === w.contact_id),
      );
      const pick = mine.find((d) => !d.status || d.status === "open") ?? mine[0];
      return pick?.stage_id ?? null;
    },
    [deals],
  );
  const stageName = (id: string | null) => (id ? stages.find((x) => x.id === id)?.name ?? "—" : "Sem card");
  const byStage = useMemo(
    () =>
      (scored ?? []).filter((w) => {
        if (onlyLate && !w.late) return false;
        if (stageSel.length === 0) return true;
        const sid = stageOf(w);
        return sid ? stageSel.includes(sid) : stageSel.includes(NO_CARD);
      }),
    [scored, stageSel, onlyLate, stageOf],
  );
  const stats = useMemo(
    () =>
      aggregateByAgent(byStage).filter((x) => sellers.length === 0 || sellers.includes(x.agentId ?? "none")),
    [byStage, sellers],
  );
  const filtered = useMemo(
    () => byStage.filter((w) => sellers.length === 0 || sellers.includes(w.agent_id ?? "none")),
    [byStage, sellers],
  );
  const team = useMemo(() => teamTotals(filtered), [filtered]);
  const nameOf = (id: string | null) => (id ? names[id] ?? "—" : "Sem vendedor");
  const sellerOptions = useMemo(() => {
    const ids = new Set<string>();
    for (const w of scored ?? []) ids.add(w.agent_id ?? "none");
    return [...ids].sort((a, b) =>
      (a === "none" ? "~" : names[a] ?? "").localeCompare(b === "none" ? "~" : names[b] ?? ""),
    );
  }, [scored, names]);
  const toggle = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  const anyFilter = sellers.length > 0 || stageSel.length > 0 || onlyLate;
  const clearFilters = () => {
    setSellers([]);
    setStageSel([]);
    setOnlyLate(false);
  };

  function exportCsv() {
    if (!scored) return;
    const summary = toCsv(
      ["Vendedor", "Envios", "Atendidos", "Tempo médio (min)", "Dentro da meta (%)", "Maior tempo (min)", "Aguardando agora", "Atrasados agora"],
      stats.map((s) => [
        nameOf(s.agentId),
        s.waits,
        s.answered,
        s.avgSeconds === null ? null : Math.round(s.avgSeconds / 60),
        s.onTimePct,
        s.worstSeconds === null ? null : Math.round(s.worstSeconds / 60),
        s.openNow,
        s.lateNow,
      ]),
    );
    const list = toCsv(
      ["Cliente", "Telefone", "Vendedor", "Etapa", "Motivo", "Enviado em", "Atendido em", "Tempo útil (min)", "Fora da meta"],
      filtered.map((w) => [
        w.contact?.name ?? "",
        w.contact?.phone ?? "",
        nameOf(w.agent_id),
        stageName(stageOf(w)),
        REASON[w.reason],
        new Date(w.started_at).toLocaleString("pt-BR"),
        w.answered_at ? new Date(w.answered_at).toLocaleString("pt-BR") : "aguardando",
        Math.round(w.seconds / 60),
        w.late ? "sim" : "não",
      ]),
    );
    const blob = new Blob(["\ufeff" + "Resumo por vendedor\n" + summary + "\n\nEnvios no período\n" + list], {
      type: "text/csv;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `tempo-de-atendimento_${period}_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function exportPdf() {
    if (!scored) return;
    const filters = [
      sellers.length > 0 && `Vendedores: ${sellers.map((x) => nameOf(x === "none" ? null : x)).join(", ")}`,
      stageSel.length > 0 && `Etapas: ${stageSel.map((x) => stageName(x === NO_CARD ? null : x)).join(", ")}`,
      onlyLate && "Só atrasados",
    ].filter((x): x is string => !!x);
    const opened = openReport({
      fileName: `tempo-de-atendimento_${period}_${new Date().toISOString().slice(0, 10)}`,
      title: "Tempo de atendimento",
      details: [
        `Período: ${PERIODS.find((p) => p.id === period)?.label}${cal ? ` · Meta: ${cal.limit} min` : ""}`,
        ...filters,
      ],
      company,
      generatedAt: new Date().toLocaleString("pt-BR"),
      tables: [
        {
          title: "Resumo por vendedor",
          headers,
          numeric: [1, 2, 3, 4, 5, 6, 7],
          rows: stats.map((s) => [
            nameOf(s.agentId),
            s.waits,
            s.answered,
            formatMinutes(s.avgSeconds),
            s.onTimePct === null ? "—" : `${s.onTimePct}%`,
            formatMinutes(s.worstSeconds),
            s.openNow,
            s.lateNow,
          ]),
        },
        {
          title: `Envios no período (${filtered.length})`,
          headers: ["Cliente", "Vendedor", "Etapa", "Motivo", "Enviado em", "Atendido em", "Tempo", "Fora da meta"],
          numeric: [6],
          rows: filtered.map((w) => [
            w.contact?.name || w.contact?.phone || "Cliente",
            nameOf(w.agent_id),
            stageName(stageOf(w)),
            REASON[w.reason],
            fmtDate(w.started_at),
            w.answered_at ? fmtDate(w.answered_at) : "aguardando",
            formatMinutes(w.seconds),
            w.late ? "sim" : "não",
          ]),
        },
      ],
    });
    if (!opened) toast.error("O navegador bloqueou a aba do relatório. Libere pop-ups para o CRM.");
  }

  const headers = ["Vendedor", "Envios", "Atendidos", "Tempo médio", "Dentro da meta", "Maior tempo", "Aguardando agora", "Atrasados agora"];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Tempo de atendimento</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Tempo útil até a primeira resposta humana.{cal ? ` Meta: ${cal.limit} min.` : ""}{" "}
            <Link href="/settings?tab=hours" className="inline-flex items-center gap-1 text-primary hover:underline">
              <Settings2 className="size-3.5" /> Horário e meta
            </Link>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {PERIODS.map((p) => (
            <Button
              key={p.id}
              variant={period === p.id ? "default" : "ghost"}
              size="sm"
              onClick={() => setPeriod(p.id)}
            >
              {p.label}
            </Button>
          ))}
          <Button variant="outline" size="sm" onClick={() => void load()} aria-label="Atualizar">
            <RefreshCw className="size-3.5" />
          </Button>
          <Button variant="outline" size="sm" onClick={exportCsv} disabled={!scored || scored.length === 0}>
            <Download className="size-3.5" /> Exportar CSV
          </Button>
          <Button variant="outline" size="sm" onClick={exportPdf} disabled={!scored || scored.length === 0 || !ready}>
            <Printer className="size-3.5" /> PDF
          </Button>
        </div>
      </div>

      {scored && scored.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-muted-foreground">Filtrar:</span>
          <DropdownMenu>
            <DropdownMenuTrigger
              className={cn(
                "inline-flex h-8 items-center gap-1 rounded-md border border-border px-2.5 text-xs hover:bg-muted",
                sellers.length > 0 ? "border-primary/60 text-primary" : "text-muted-foreground",
              )}
            >
              Vendedores{sellers.length > 0 ? ` (${sellers.length})` : ""}
              <ChevronDown className="size-3" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="max-h-72 w-60 border-border bg-popover">
              <DropdownMenuGroup>
                {sellerOptions.map((id) => (
                  <DropdownMenuCheckboxItem
                    key={id}
                    checked={sellers.includes(id)}
                    onCheckedChange={() => setSellers((prev) => toggle(prev, id))}
                    className="text-sm text-popover-foreground"
                  >
                    {nameOf(id === "none" ? null : id)}
                  </DropdownMenuCheckboxItem>
                ))}
              </DropdownMenuGroup>
            </DropdownMenuContent>
          </DropdownMenu>
          <DropdownMenu>
            <DropdownMenuTrigger
              className={cn(
                "inline-flex h-8 items-center gap-1 rounded-md border border-border px-2.5 text-xs hover:bg-muted",
                stageSel.length > 0 ? "border-primary/60 text-primary" : "text-muted-foreground",
              )}
            >
              Etapas{stageSel.length > 0 ? ` (${stageSel.length})` : ""}
              <ChevronDown className="size-3" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="max-h-72 w-64 border-border bg-popover">
              <DropdownMenuGroup>
                <DropdownMenuCheckboxItem
                  checked={stageSel.includes(NO_CARD)}
                  onCheckedChange={() => setStageSel((prev) => toggle(prev, NO_CARD))}
                  className="text-sm text-popover-foreground"
                >
                  Sem card
                </DropdownMenuCheckboxItem>
                {stages.map((x) => (
                  <DropdownMenuCheckboxItem
                    key={x.id}
                    checked={stageSel.includes(x.id)}
                    onCheckedChange={() => setStageSel((prev) => toggle(prev, x.id))}
                    className="text-sm text-popover-foreground"
                  >
                    <span className="truncate">
                      {x.name}
                      <span className="ml-1 text-xs text-muted-foreground">· {x.pipeline}</span>
                    </span>
                  </DropdownMenuCheckboxItem>
                ))}
              </DropdownMenuGroup>
              {stageSel.length > 0 && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onClick={() => setStageSel([])} className="text-sm text-primary">
                    Todas as etapas
                  </DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
          <Button variant={onlyLate ? "default" : "outline"} size="sm" onClick={() => setOnlyLate((v) => !v)}>
            Só atrasados
          </Button>
          {anyFilter && (
            <button
              type="button"
              onClick={clearFilters}
              className="inline-flex items-center gap-1 text-xs text-primary hover:underline"
            >
              <X className="size-3" /> Limpar filtros
            </button>
          )}
        </div>
      )}

      {error ? (
        <p className="text-sm text-destructive">{error}</p>
      ) : !scored ? (
        <div className="flex h-40 items-center justify-center">
          <Loader2 className="size-6 animate-spin text-primary" />
        </div>
      ) : scored.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border bg-muted/40 p-8 text-center text-sm text-muted-foreground">
          Nenhum envio no período. O relógio começa quando um lead é atribuído, quando o cliente pede humano ou
          quando ele escreve com o bot pausado.
        </div>
      ) : (
        <>
          <div className="overflow-x-auto rounded-xl border border-border bg-card">
            <table className="w-full text-sm">
              <thead className="border-b border-border text-xs text-muted-foreground">
                <tr>
                  {headers.map((h, i) => (
                    <th key={h} className={cn("px-3 py-2 font-medium", i === 0 ? "text-left" : "text-right")}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {stats.map((s) => {
                  const key = s.agentId ?? "none";
                  const active = sellers.length === 1 && sellers[0] === key;
                  return (
                    <tr
                      key={key}
                      onClick={() => setSellers(active ? [] : [key])}
                      className={cn(
                        "cursor-pointer border-b border-border/60 last:border-0 hover:bg-muted/40",
                        active && "bg-primary/10",
                      )}
                    >
                      <td className="px-3 py-2 font-medium text-foreground">{nameOf(s.agentId)}</td>
                      <td className="px-3 py-2 text-right">{s.waits}</td>
                      <td className="px-3 py-2 text-right">{s.answered}</td>
                      <td className="px-3 py-2 text-right">{formatMinutes(s.avgSeconds)}</td>
                      <td
                        className={cn(
                          "px-3 py-2 text-right font-medium",
                          s.onTimePct !== null && s.onTimePct < 80 && "text-destructive",
                        )}
                      >
                        {s.onTimePct === null ? "—" : `${s.onTimePct}%`}
                      </td>
                      <td className="px-3 py-2 text-right">{formatMinutes(s.worstSeconds)}</td>
                      <td className="px-3 py-2 text-right">{s.openNow}</td>
                      <td className={cn("px-3 py-2 text-right", s.lateNow > 0 && "font-semibold text-destructive")}>
                        {s.lateNow}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-border bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
              <span>
                {sellers.length === 1
                  ? `${nameOf(sellers[0] === "none" ? null : sellers[0])}: `
                  : anyFilter
                    ? "Filtrados: "
                    : "Equipe: "}
                <b className="text-foreground">{team.answered}</b> atendimentos · tempo médio{" "}
                <b className="text-foreground">{formatMinutes(team.avgSeconds)}</b>
              </span>
              {anyFilter && (
                <button
                  type="button"
                  onClick={clearFilters}
                  className="inline-flex items-center gap-1 text-primary hover:underline"
                >
                  <X className="size-3" /> Ver todos
                </button>
              )}
            </div>
          </div>

          <div>
            <h2 className="mb-2 text-sm font-semibold text-foreground">Envios no período ({filtered.length})</h2>
            <div className="overflow-x-auto rounded-xl border border-border bg-card">
              <table className="w-full text-sm">
                <thead className="border-b border-border text-xs text-muted-foreground">
                  <tr>
                    {["Cliente", "Vendedor", "Etapa", "Motivo", "Enviado em", "Atendido em", "Tempo"].map((h, i) => (
                      <th key={h} className={cn("px-3 py-2 font-medium", i === 6 ? "text-right" : "text-left")}>
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {filtered.slice(0, 500).map((w) => (
                    <tr
                      key={w.id}
                      onClick={() => router.push(`/inbox?c=${w.conversation_id}`)}
                      className={cn(
                        "cursor-pointer border-b border-border/60 last:border-0 hover:bg-muted/40",
                        w.open && w.late && "late-glow",
                      )}
                    >
                      <td className="px-3 py-2 font-medium text-foreground">
                        {w.contact?.name || w.contact?.phone || "Cliente"}
                      </td>
                      <td className={cn("px-3 py-2", w.late && "font-semibold text-foreground")}>
                        {nameOf(w.agent_id)}
                      </td>
                      <td className="px-3 py-2 text-muted-foreground">{stageName(stageOf(w))}</td>
                      <td className="px-3 py-2 text-muted-foreground">{REASON[w.reason]}</td>
                      <td className="px-3 py-2">{fmtDate(w.started_at)}</td>
                      <td className="px-3 py-2">{w.answered_at ? fmtDate(w.answered_at) : "aguardando"}</td>
                      <td className="px-3 py-2 text-right">
                        {w.late ? (
                          <span
                            className={cn(
                              "rounded-full px-1.5 py-0.5 text-[11px] font-semibold",
                              w.open
                                ? "bg-destructive text-white"
                                : "border border-amber-500/70 text-amber-600 dark:text-amber-400",
                            )}
                          >
                            {formatMinutes(w.seconds)}
                          </span>
                        ) : (
                          formatMinutes(w.seconds)
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
