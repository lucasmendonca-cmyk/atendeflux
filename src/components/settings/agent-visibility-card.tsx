"use client";

import { useEffect, useState } from "react";
import { Eye, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";
import { AGENT_VISIBILITY, type AgentVisibility } from "@/lib/auth/agent-visibility";

/**
 * Manager-only card: what agents (and viewers) can see. Enforced in the
 * database (RLS, migration 075); admins and the owner always see all.
 */
export function AgentVisibilityCard() {
  const t = useTranslations("Settings.agentVisibility");
  const [value, setValue] = useState<AgentVisibility | null>(null);
  const [saving, setSaving] = useState<AgentVisibility | null>(null);

  useEffect(() => {
    let alive = true;
    fetch("/api/account/agent-visibility", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => alive && setValue(j?.agent_visibility ?? "all"))
      .catch(() => alive && setValue("all"));
    return () => {
      alive = false;
    };
  }, []);

  async function pick(next: AgentVisibility) {
    if (next === value || saving) return;
    setSaving(next);
    try {
      const res = await fetch("/api/account/agent-visibility", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ agent_visibility: next }),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        toast.error(j?.error ?? t("saveError"));
        return;
      }
      setValue(next);
      toast.success(t("saved"));
    } catch {
      toast.error(t("saveError"));
    } finally {
      setSaving(null);
    }
  }

  return (
    <div className="rounded-xl border border-border bg-card p-4">
      <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground">
        <Eye className="size-4 text-muted-foreground" />
        {t("title")}
      </h3>
      <p className="mt-1 text-xs text-muted-foreground">{t("description")}</p>

      <div role="radiogroup" aria-label={t("title")} className="mt-3 grid gap-2 sm:grid-cols-3">
        {AGENT_VISIBILITY.map((opt) => {
          const active = value === opt;
          return (
            <button
              key={opt}
              type="button"
              role="radio"
              aria-checked={active}
              disabled={value === null || !!saving}
              onClick={() => pick(opt)}
              className={cn(
                "flex flex-col items-start gap-1 rounded-lg border p-3 text-left transition-colors disabled:opacity-70",
                active
                  ? "border-primary/60 bg-primary/10 ring-2 ring-primary/30"
                  : "border-border hover:bg-muted/40",
              )}
            >
              <span className="flex items-center gap-1.5 text-sm font-medium text-foreground">
                {saving === opt && <Loader2 className="size-3.5 animate-spin" />}
                {t(`options.${opt}.label`)}
              </span>
              <span className="text-xs text-muted-foreground">{t(`options.${opt}.hint`)}</span>
            </button>
          );
        })}
      </div>
      <p className="mt-3 text-xs text-muted-foreground">{t("assignRule")}</p>
    </div>
  );
}
