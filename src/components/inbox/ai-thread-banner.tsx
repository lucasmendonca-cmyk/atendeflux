"use client";

import { useState, useEffect, useCallback } from "react";
import { Bot, Hand, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import { useAuth } from "@/hooks/use-auth";
import { fetchAiAccountStatus } from "@/lib/ai/account-status-cache";

interface AiThreadBannerProps {
  conversationId: string;
  /** `conversations.ai_autoreply_disabled` — bot paused on this thread. */
  disabled: boolean;
  /** `conversations.ai_paused_until` — quiet after a human reply. */
  pausedUntil?: string | null;
  /** `conversations.human_requested_at` — customer waiting for a human. */
  humanRequestedAt?: string | null;
  /** `conversations.ai_handoff_summary` — note the bot left on handoff. */
  handoffSummary?: string | null;
  /** Current assignee; when a human owns the thread the bot won't run,
   *  so the "AI active" banner is suppressed. */
  assignedAgentId?: string | null;
  /** The acting agent — "Take over" assigns the thread to them. */
  currentUserId?: string | null;
  /** Called after a successful toggle so the parent can patch its local
   *  conversation state (the realtime UPDATE also arrives, but this keeps
   *  the banner instant). */
  onChange?: (patch: {
    ai_autoreply_disabled: boolean;
    assigned_agent_id?: string | null;
    ai_paused_until?: string | null;
    human_requested_at?: string | null;
  }) => void;
}

/**
 * Inbox banner that surfaces + controls the AI auto-reply bot per
 * conversation:
 *   - bot active here → "AI is replying automatically" + [Take over]
 *   - bot paused here → the handoff note (if any) + [Resume AI]
 * Renders nothing when the account has no auto-reply configured, or when
 * the bot is active but a human already owns the thread (nothing to do).
 */
export function AiThreadBanner({
  conversationId,
  disabled,
  pausedUntil,
  humanRequestedAt,
  handoffSummary,
  currentUserId,
  onChange,
}: AiThreadBannerProps) {
  const t = useTranslations("Inbox.aiBanner");
  const { accountId } = useAuth();
  const [autoReplyOn, setAutoReplyOn] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  // Optimistic local mirror of the pause flag so the banner flips
  // instantly on click; re-seeds whenever the thread (or its server
  // state via realtime) changes.
  const [paused, setPaused] = useState(disabled);
  useEffect(() => setPaused(disabled), [conversationId, disabled]);
  // Quiet because a human replied recently (phone, inbox or relay).
  const [timedPause, setTimedPause] = useState<string | null>(pausedUntil ?? null);
  useEffect(() => setTimedPause(pausedUntil ?? null), [conversationId, pausedUntil]);
  const [, forceTick] = useState(0);
  useEffect(() => {
    if (!timedPause) return;
    const ms = new Date(timedPause).getTime() - Date.now();
    if (ms <= 0 || ms > 7 * 24 * 3600_000) return;
    const id = setTimeout(() => forceTick((n) => n + 1), ms + 500);
    return () => clearTimeout(id);
  }, [timedPause]);
  const pausedByHuman = !!timedPause && new Date(timedPause).getTime() > Date.now();

  useEffect(() => {
    if (!accountId) return;
    let alive = true;
    fetchAiAccountStatus(accountId).then((s) => alive && setAutoReplyOn(s.autoReplyOn));
    return () => {
      alive = false;
    };
  }, [accountId]);

  const toggle = useCallback(
    async (paused: boolean) => {
      setBusy(true);
      try {
        const res = await fetch(`/api/ai/autoreply/${conversationId}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          // "Take over" also assigns the thread to the acting agent.
          body: JSON.stringify({ paused, assign_to_me: paused }),
        });
        if (!res.ok) {
          const j = await res.json().catch(() => ({}));
          toast.error(j?.error ?? t("updateError"));
          return;
        }
        const j = await res.json().catch(() => ({}));
        setPaused(paused);
        if (!paused) setTimedPause(null);
        onChange?.({
          ai_autoreply_disabled: paused,
          ...(paused ? {} : { ai_paused_until: null, human_requested_at: null }),
          // Take over assigns to the acting agent; resume releases only
          // the caller's own assignment. The realtime UPDATE reconciles
          // the exact value either way.
          ...(paused
            ? currentUserId
              ? { assigned_agent_id: currentUserId }
              : {}
            : j?.unassigned
              ? { assigned_agent_id: null }
              : {}),
        });
        toast.success(paused ? t("tookOver") : t("resumed"));
      } catch {
        toast.error(t("networkError"));
      } finally {
        setBusy(false);
      }
    },
    [conversationId, currentUserId, onChange, t],
  );

  // Account has no auto-reply → nothing to show. (Still loading → nothing.)
  if (!autoReplyOn) return null;

  // One control for both states: a two-way switch "Bot conversando /
  // Humano conversando". Paused = a human took over, the model handed
  // off, or a human replied and the inactivity window is running.
  const humanMode = paused || pausedByHuman;
  const until =
    pausedByHuman && timedPause && new Date(timedPause).getFullYear() < 9000
      ? new Date(timedPause).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
      : null;
  const notes = humanMode
    ? [
        humanRequestedAt ? t("humanRequested") : null,
        !paused && until ? t("backAt", { time: until }) : null,
      ].filter(Boolean).join(" · ")
    : "";

  return (
    <Banner tone={humanMode ? "muted" : "primary"}>
      <div
        role="radiogroup"
        aria-label={t("switchLabel")}
        className="inline-flex flex-shrink-0 rounded-lg border border-border bg-card p-0.5"
      >
        <SwitchOption
          active={!humanMode}
          busy={busy && humanMode}
          icon={Bot}
          onClick={() => humanMode && toggle(false)}
        >
          {t("botTalking")}
        </SwitchOption>
        <SwitchOption
          active={humanMode}
          busy={busy && !humanMode}
          icon={Hand}
          onClick={() => !humanMode && toggle(true)}
        >
          {t("humanTalking")}
        </SwitchOption>
      </div>
      <div className="min-w-0 flex-1">
        {notes && <p className="truncate font-medium text-foreground">{notes}</p>}
        {humanMode && handoffSummary ? (
          <p className="truncate text-muted-foreground" title={handoffSummary}>
            {handoffSummary}
          </p>
        ) : !notes ? (
          <p className="truncate text-muted-foreground">
            {humanMode ? t("humanHint") : t("botHint")}
          </p>
        ) : null}
      </div>
    </Banner>
  );
}

function SwitchOption({
  active,
  busy,
  icon: Icon,
  onClick,
  children,
}: {
  active: boolean;
  busy: boolean;
  icon: typeof Hand;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={active}
      onClick={onClick}
      disabled={busy}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors disabled:opacity-60",
        active
          ? "bg-primary text-primary-foreground shadow-sm"
          : "text-muted-foreground hover:bg-muted hover:text-foreground",
      )}
    >
      {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Icon className="h-3.5 w-3.5" />}
      {children}
    </button>
  );
}

function Banner({
  tone,
  children,
}: {
  tone: "primary" | "muted";
  children: React.ReactNode;
}) {
  return (
    <div
      className={cn(
        "flex items-center gap-3 border-b px-3 py-2 text-xs sm:px-4",
        tone === "primary"
          ? "border-primary/20 bg-primary/5"
          : "border-border bg-muted/40",
      )}
    >
      {children}
    </div>
  );
}
