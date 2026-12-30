import { describe, it, expect } from "vitest";
import type { Conversation } from "@/types";
import { applyMultiFilter, NO_CARD, type MultiFilter } from "./multi-filter";

const conv = (id: string, over: Partial<Conversation> = {}, nonCommercial = false): Conversation =>
  ({
    id,
    contact_id: `ct-${id}`,
    status: "open",
    unread_count: 0,
    assigned_agent_id: null,
    contact: { id: `ct-${id}`, non_commercial: nonCommercial },
    ...over,
  }) as unknown as Conversation;

const base: MultiFilter = { statuses: [], stages: [], commercial: true, nonCommercial: false };
const ids = (cs: Conversation[]) => cs.map((c) => c.id);

describe("applyMultiFilter", () => {
  const list = [
    conv("a"),
    conv("b", { status: "closed" }),
    conv("c", { unread_count: 2 }),
    conv("d", {}, true),
  ];
  const deals = [{ contactId: "ct-a", stageId: "s1", assignedTo: null }];

  it("hides non-commercial by default", () => {
    expect(ids(applyMultiFilter(list, base, [], 0))).toEqual(["a", "b", "c"]);
  });

  it("shows both kinds when both are checked", () => {
    expect(ids(applyMultiFilter(list, { ...base, nonCommercial: true }, [], 0))).toEqual(["a", "b", "c", "d"]);
  });

  it("shows only non-commercial", () => {
    expect(ids(applyMultiFilter(list, { ...base, commercial: false, nonCommercial: true }, [], 0))).toEqual(["d"]);
  });

  it("ORs statuses", () => {
    expect(ids(applyMultiFilter(list, { ...base, statuses: ["closed", "unread"] }, [], 0))).toEqual(["b", "c"]);
  });

  it("filters by stage and by 'no card'", () => {
    expect(ids(applyMultiFilter(list, { ...base, stages: ["s1"] }, deals, 0))).toEqual(["a"]);
    expect(ids(applyMultiFilter(list, { ...base, stages: [NO_CARD] }, deals, 0))).toEqual(["b", "c"]);
    expect(ids(applyMultiFilter(list, { ...base, stages: ["s1", NO_CARD] }, deals, 0))).toEqual(["a", "b", "c"]);
  });

  it("filters by lead source and 'sem origem'", () => {
    const withSrc = [conv("x"), conv("y")];
    (withSrc[0].contact as { lead_source_id?: string }).lead_source_id = "src1";
    expect(ids(applyMultiFilter(withSrc, { ...base, sources: ["src1"] }, [], 0))).toEqual(["x"]);
    expect(ids(applyMultiFilter(withSrc, { ...base, sources: ["__none"] }, [], 0))).toEqual(["y"]);
  });
});
