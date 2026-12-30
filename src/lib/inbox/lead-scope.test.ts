import { describe, expect, it } from "vitest";
import type { Conversation } from "@/types";
import { matchesLeadScope, type OpenDealRef } from "./lead-scope";

const conv = (over: Partial<Conversation>) =>
  ({ id: "c1", contact_id: "k1", assigned_agent_id: undefined, ...over }) as Conversation;

const deals: OpenDealRef[] = [
  { contactId: "k1", stageId: "s1", assignedTo: "p-me" },
  { contactId: "k2", stageId: "s2", assignedTo: "p-other" },
];
const base = { userId: "u-me", profileId: "p-me", openDeals: deals, stageId: null };

describe("matchesLeadScope", () => {
  it("all shows everything", () => {
    expect(matchesLeadScope(conv({ contact_id: "k9" }), { ...base, scope: "all" })).toBe(true);
  });
  it("mine: assigned conversation", () => {
    expect(matchesLeadScope(conv({ contact_id: "k9", assigned_agent_id: "u-me" }), { ...base, scope: "mine" })).toBe(true);
  });
  it("mine: own card counts", () => {
    expect(matchesLeadScope(conv({ contact_id: "k1" }), { ...base, scope: "mine" })).toBe(true);
  });
  it("mine: someone else's lead is hidden", () => {
    expect(matchesLeadScope(conv({ contact_id: "k2", assigned_agent_id: "u-other" }), { ...base, scope: "mine" })).toBe(false);
  });
  it("stage filter", () => {
    expect(matchesLeadScope(conv({ contact_id: "k1" }), { ...base, scope: "all", stageId: "s1" })).toBe(true);
    expect(matchesLeadScope(conv({ contact_id: "k1" }), { ...base, scope: "all", stageId: "s2" })).toBe(false);
  });
});
