"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import type { LeadSource } from "@/lib/lead-source/link";

/** Origens da conta (migration 080), com cache compartilhado por 60 s. */
let cache: { at: number; rows: LeadSource[] } | null = null;
let inflight: Promise<LeadSource[]> | null = null;

async function fetchSources(): Promise<LeadSource[]> {
  if (cache && Date.now() - cache.at < 60_000) return cache.rows;
  inflight ??= (async () => {
    const { data } = await createClient()
      .from("lead_sources")
      .select("id, name, code, position")
      .order("position")
      .order("name");
    const rows = (data ?? []) as LeadSource[];
    cache = { at: Date.now(), rows };
    inflight = null;
    return rows;
  })();
  return inflight;
}

export function useLeadSources() {
  const [rows, setRows] = useState<LeadSource[]>(cache?.rows ?? []);
  useEffect(() => {
    let alive = true;
    void fetchSources().then((r) => {
      if (alive) setRows(r);
    });
    return () => {
      alive = false;
    };
  }, []);
  return {
    sources: rows,
    nameOf: (id: string | null | undefined) => (id ? rows.find((s) => s.id === id)?.name ?? null : null),
  };
}
