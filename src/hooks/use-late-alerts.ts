"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { playLateBeep } from "@/lib/response-time/beep";

/**
 * Som + notificação do sistema quando chega um aviso de atraso
 * (notifications.type = 'response_late', migration 076). Vários avisos
 * juntos viram uma notificação só.
 */
export function useLateAlerts(): void {
  const { user } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (!user?.id) return;
    const supabase = createClient();
    let batch: { title: string; body: string }[] = [];
    let timer: ReturnType<typeof setTimeout> | null = null;

    const flush = () => {
      const items = batch;
      batch = [];
      timer = null;
      if (items.length === 0) return;
      playLateBeep();
      if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
      const sellerAlert = items.some((i) => i.title.includes("Atendimento atrasado"));
      const title = items.length === 1 ? items[0].title : `⏱ ${items.length} atendimentos passaram da meta`;
      const body =
        items.length === 1
          ? items[0].body
          : items
              .slice(0, 3)
              .map((i) => i.body)
              .join("\n") + (items.length > 3 ? "\n…" : "");
      const n = new Notification(title, { body, requireInteraction: sellerAlert, tag: "response-late" });
      n.onclick = () => {
        window.focus();
        router.push("/pipelines");
        n.close();
      };
    };

    const channel = supabase
      .channel(`late-alerts:${user.id}`)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "notifications", filter: `user_id=eq.${user.id}` },
        (payload) => {
          const row = payload.new as { type?: string; title?: string; body?: string };
          if (row.type !== "response_late") return;
          batch.push({ title: row.title ?? "⏱ Atraso", body: row.body ?? "" });
          if (!timer) timer = setTimeout(flush, 1500);
        },
      )
      .subscribe();
    return () => {
      if (timer) clearTimeout(timer);
      supabase.removeChannel(channel);
    };
  }, [user?.id, router]);
}
