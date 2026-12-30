"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Download, Loader2, Printer, RefreshCw, Settings2 } from "lucide-react";
import { toast } from "sonner";
import { createClient } from "@/lib/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { useReportCompany } from "@/hooks/use-report-company";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { formatCurrency } from "@/lib/currency";
import { toCsv } from "@/lib/response-time/report";
import { openReport } from "@/lib/report/print";
import { aggregateBySource, type ContactRow, type DealRow } from "@/lib/lead-source/report";
import type { LeadSource } from "@/lib/lead-source/link";

/**
 * Relatório "Origem dos leads" (migration 080): leads novos no período por
 * origem, cards, ganhos e conversão. Contatos não comerciais ficam fora.
 */

type Period = "today" | "7" | "30" | "90" | "all";
const PERIODS: { id: Period; label: string }[] = [
  { id: "today", label: "Hoje" },
  { id: "7", label: "7 dias" },
  { id: "30", label: "30 dias" },
  { id: "90", label: "90 dias" },
  { id: "all", label: "Tudo" },
];

function periodStart(p: Period): string | null {
  if (p === "all") return null;
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  if (p !== "today") d.setDate(d.getDate() - (Number(p) - 1));
  return d.toISOString();
}

export default function OriginsPage() {
  const { accountId, defaultCurrency } = useAuth();
  const { company, ready } = useReportCompany();
  const [period, setPeriod] = useState<Period>("30");
  const [contacts, setContacts] = useState<ContactRow[] | null>(null);
  const [deals, setDeals] = useState<DealRow[]>([]);
  const [sources, setSources] = useState<LeadSource[]>([]);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!accountId) return;
    setContacts(null);
    const supabase = createClient();
    let q = supabase
      .from("contacts")
      .select("id, lead_source_id")
      .eq("account_id", accountId)
      .eq("non_commercial", false)
      .limit(10000);
    const start = periodStart(period);
    if (start) q = q.gte("created_at", start);
    const [c, s] = await Promise.all([
      q,
      supabase.from("lead_sources").select("id, name, code, position").eq("account_id", accountId).order("position"),
    ]);
    if (c.error) {
      setError(c.error.message);
      return;
    }
    const rows = (c.data ?? []) as ContactRow[];
    const ids = rows.map((r) => r.id);
    const dealRows: DealRow[] = [];
    for (let i = 0; i < ids.length; i += 200) {
      const { data } = await supabase
        .from("deals")
        .select("contact_id, status, value")
        .eq("account_id", accountId)
        .in("contact_id", ids.slice(i, i + 200));
      dealRows.push(...((data ?? []) as DealRow[]));
    }
    setError(null);
    setSources((s.data ?? []) as LeadSource[]);
    setDeals(dealRows);
    setContacts(rows);
  }, [accountId, period]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const stats = useMemo(() => (contacts ? aggregateBySource(contacts, deals) : null), [contacts, deals]);
  const nameOf = (id: string | null) => (id ? sources.find((s) => s.id === id)?.name ?? "—" : "Sem origem");
  const money = (v: number) => formatCurrency(v, defaultCurrency);
  const total = useMemo(
    () =>
      (stats ?? []).reduce(
        (a, s) => ({ leads: a.leads + s.leads, cards: a.cards + s.cards, won: a.won + s.won, wonValue: a.wonValue + s.wonValue }),
        { leads: 0, cards: 0, won: 0, wonValue: 0 },
      ),
    [stats],
  );
  const maxLeads = Math.max(1, ...(stats ?? []).map((s) => s.leads));

  function exportCsv() {
    if (!stats) return;
    const csv = toCsv(
      ["Origem", "Leads", "Cards", "Ganhos", "Perdidos", "Valor ganho", "Conversão (%)"],
      stats.map((s) => [nameOf(s.sourceId), s.leads, s.cards, s.won, s.lost, s.wonValue, s.conversionPct]),
    );
    const blob = new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `origem-dos-leads_${period}_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function exportPdf() {
    if (!stats) return;
    const opened = openReport({
      fileName: `origem-dos-leads_${period}_${new Date().toISOString().slice(0, 10)}`,
      title: "Origem dos leads",
      details: [`Período: ${PERIODS.find((p) => p.id === period)?.label}`],
      company,
      generatedAt: new Date().toLocaleString("pt-BR"),
      tables: [
        {
          headers,
          numeric: [1, 2, 3, 4, 5, 6],
          rows: stats.map((s) => [
            nameOf(s.sourceId),
            s.leads,
            s.cards,
            s.won,
            s.lost,
            money(s.wonValue),
            s.conversionPct === null ? "—" : `${s.conversionPct}%`,
          ]),
          footer: ["Total", total.leads, total.cards, total.won, "", money(total.wonValue), ""],
        },
      ],
    });
    if (!opened) toast.error("O navegador bloqueou a aba do relatório. Libere pop-ups para o CRM.");
  }

  const headers = ["Origem", "Leads", "Cards", "Ganhos", "Perdidos", "Valor ganho", "Conversão"];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Origem dos leads</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Leads que chegaram no período, por canal. Sem texto pronto reconhecido, o vendedor escolhe a
            origem na conversa.{" "}
            <Link href="/settings?tab=origins" className="inline-flex items-center gap-1 text-primary hover:underline">
              <Settings2 className="size-3.5" /> Origens e links
            </Link>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {PERIODS.map((p) => (
            <Button key={p.id} variant={period === p.id ? "default" : "ghost"} size="sm" onClick={() => setPeriod(p.id)}>
              {p.label}
            </Button>
          ))}
          <Button variant="outline" size="sm" onClick={() => void load()} aria-label="Atualizar">
            <RefreshCw className="size-3.5" />
          </Button>
          <Button variant="outline" size="sm" onClick={exportCsv} disabled={!stats || stats.length === 0}>
            <Download className="size-3.5" /> Exportar CSV
          </Button>
          <Button variant="outline" size="sm" onClick={exportPdf} disabled={!stats || stats.length === 0 || !ready}>
            <Printer className="size-3.5" /> PDF
          </Button>
        </div>
      </div>

      {error ? (
        <p className="text-sm text-destructive">{error}</p>
      ) : !stats ? (
        <div className="flex h-40 items-center justify-center">
          <Loader2 className="size-6 animate-spin text-primary" />
        </div>
      ) : stats.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border bg-muted/40 p-8 text-center text-sm text-muted-foreground">
          Nenhum lead novo no período.
        </div>
      ) : (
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
              {stats.map((s) => (
                <tr key={s.sourceId ?? "none"} className="border-b border-border/60 last:border-0">
                  <td className="px-3 py-2">
                    <div className={cn("font-medium", s.sourceId ? "text-foreground" : "text-amber-600 dark:text-amber-400")}>
                      {nameOf(s.sourceId)}
                    </div>
                    <div className="mt-1 h-1.5 rounded-full bg-muted">
                      <div className="h-1.5 rounded-full bg-primary" style={{ width: `${(s.leads / maxLeads) * 100}%` }} />
                    </div>
                  </td>
                  <td className="px-3 py-2 text-right font-semibold">{s.leads}</td>
                  <td className="px-3 py-2 text-right">{s.cards}</td>
                  <td className="px-3 py-2 text-right">{s.won}</td>
                  <td className="px-3 py-2 text-right">{s.lost}</td>
                  <td className="px-3 py-2 text-right">{money(s.wonValue)}</td>
                  <td className="px-3 py-2 text-right">{s.conversionPct === null ? "—" : `${s.conversionPct}%`}</td>
                </tr>
              ))}
            </tbody>
            <tfoot className="border-t border-border bg-muted/30 text-xs">
              <tr>
                <td className="px-3 py-2 font-medium">Total</td>
                <td className="px-3 py-2 text-right font-semibold">{total.leads}</td>
                <td className="px-3 py-2 text-right">{total.cards}</td>
                <td className="px-3 py-2 text-right">{total.won}</td>
                <td className="px-3 py-2 text-right" />
                <td className="px-3 py-2 text-right">{money(total.wonValue)}</td>
                <td className="px-3 py-2 text-right" />
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </div>
  );
}
