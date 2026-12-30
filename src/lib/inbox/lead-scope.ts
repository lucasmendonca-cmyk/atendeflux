import type { Conversation } from "@/types";

/** "mine" = the agent's own leads; "all" = everything they can see. */
export type LeadScope = "mine" | "all";

export interface OpenDealRef {
  contactId: string;
  stageId: string;
  /** deals.assigned_to — a profiles.id. */
  assignedTo: string | null;
}

export interface LeadScopeOptions {
  scope: LeadScope;
  /** Only leads whose open card sits in this stage. */
  stageId: string | null;
  userId: string | null;
  profileId: string | null;
  openDeals: OpenDealRef[];
}

/**
 * A lead is "mine" when the conversation is assigned to me or the
 * contact has an open card where I'm the seller.
 */
export function matchesLeadScope(c: Conversation, o: LeadScopeOptions): boolean {
  const deals = o.openDeals.filter((d) => d.contactId === c.contact_id);
  if (o.stageId && !deals.some((d) => d.stageId === o.stageId)) return false;
  if (o.scope === "all") return true;
  if (o.userId && c.assigned_agent_id === o.userId) return true;
  return !!o.profileId && deals.some((d) => d.assignedTo === o.profileId);
}
