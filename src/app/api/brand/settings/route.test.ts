import { beforeEach, describe, expect, it, vi } from "vitest";

const update = vi.fn(() => ({ eq: async () => ({ error: null }) }));

vi.mock("@/lib/auth/account", () => ({
  getCurrentAccount: vi.fn(),
  requireRole: vi.fn(async () => ({ supabase: { from: () => ({ update }) }, accountId: "acc" })),
  toErrorResponse: () => new Response(null, { status: 500 }),
}));

import { PUT } from "./route";

const put = (body: unknown) =>
  PUT(new Request("http://localhost/api/brand/settings", { method: "PUT", body: JSON.stringify(body) }));

describe("PUT /api/brand/settings", () => {
  beforeEach(() => update.mockClear());

  it("saves trimmed company details and clears the empty ones", async () => {
    const res = await put({ company_document: " 12.345.678/0001-90 ", company_phone: "" });
    expect(res.status).toBe(200);
    expect(update).toHaveBeenCalledWith({ company_document: "12.345.678/0001-90", company_phone: null });
  });

  it("rejects an address over the column limit", async () => {
    const res = await put({ company_address: "a".repeat(201) });
    expect(res.status).toBe(400);
    expect(update).not.toHaveBeenCalled();
  });
});
