import type { Conversation } from "@/types";
import { applyInboxFilter, type InboxFilter } from "./inbox-filters";
import type { OpenDealRef } from "./lead-scope";

/** Etapa especial: contato sem card aberto. */
export const NO_CARD = "__none";

export interface MultiFilter {
  /** Situações marcadas (OU). Vazio = todas. */
  statuses: InboxFilter[];
  /** Etapas marcadas (OU), pode incluir NO_CARD. Vazio = todas. */
  stages: string[];
  commercial: boolean;
  nonCommercial: boolean;
  /** Origens marcadas (OU), pode incluir NO_SOURCE. Vazio/ausente = todas. */
  sources?: string[];
}

/** Origem especial: contato sem origem. */
export const NO_SOURCE = "__none";

/**
 * Filtros da Inbox em caixas de seleção: OU dentro de cada grupo, E entre
 * os grupos. Com uma única situação marcada, mantém a ordenação própria
 * dela (ex.: "Aguardando" por mais antigo).
 */
export function applyMultiFilter(
  conversations: Conversation[],
  f: MultiFilter,
  openDeals: OpenDealRef[],
  now: number,
): Conversation[] {
  let result = conversations;

  const statuses = f.statuses.filter((s) => s !== "all");
  if (statuses.length === 1) {
    result = applyInboxFilter(result, statuses[0], now);
  } else if (statuses.length > 1) {
    const keep = new Set<string>();
    for (const s of statuses) for (const c of applyInboxFilter(result, s, now)) keep.add(c.id);
    result = result.filter((c) => keep.has(c.id));
  }

  result = result.filter((c) =>
    c.contact?.non_commercial ? f.nonCommercial : f.commercial,
  );

  if (f.sources && f.sources.length > 0) {
    const wanted = new Set(f.sources);
    result = result.filter((c) =>
      c.contact?.lead_source_id ? wanted.has(c.contact.lead_source_id) : wanted.has(NO_SOURCE),
    );
  }

  if (f.stages.length > 0) {
    const wanted = new Set(f.stages);
    result = result.filter((c) => {
      const deals = openDeals.filter((d) => d.contactId === c.contact_id);
      if (deals.length === 0) return wanted.has(NO_CARD);
      return deals.some((d) => wanted.has(d.stageId));
    });
  }

  return result;
}
