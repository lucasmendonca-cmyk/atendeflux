import { describe, expect, it } from "vitest";
import { buildReportHtml, type ReportDoc } from "./print";

const doc: ReportDoc = {
  fileName: "origem_30",
  title: "Origem dos leads",
  details: ["Período: 30 dias"],
  generatedAt: "26/12/2026 08:00",
  company: {
    name: "Ótica Central",
    logoUrl: "http://localhost:3000/api/brand/logo?v=1",
    document: "12.345.678/0001-90",
    phone: "(31) 3333-4444",
    address: "Rua A, 10",
  },
  tables: [{ headers: ["Origem", "Leads"], numeric: [1], rows: [["Instagram", 3]], footer: ["Total", 3] }],
};

describe("buildReportHtml", () => {
  it("prints the logo and company details in the header", () => {
    const html = buildReportHtml(doc);
    expect(html).toContain('<img src="http://localhost:3000/api/brand/logo?v=1"');
    expect(html).toContain("Ótica Central");
    expect(html).toContain("CNPJ: 12.345.678/0001-90 · Tel.: (31) 3333-4444");
    expect(html).toContain("Rua A, 10");
    expect(html).toContain('<td>Instagram</td><td class="n">3</td>');
  });

  it("leaves out what is not filled in", () => {
    const company = { name: "Loja", logoUrl: null, document: null, phone: null, address: null };
    const html = buildReportHtml({ ...doc, company });
    expect(html).toContain("<header>");
    expect(html).not.toMatch(/<img|CNPJ|Tel\.|null/);
    expect(buildReportHtml({ ...doc, company: { ...company, name: null } })).not.toContain("<header>");
  });

  it("escapes contact names, which come from WhatsApp", () => {
    const html = buildReportHtml({
      ...doc,
      tables: [{ headers: ["Cliente"], rows: [["<img src=x onerror=alert(1)>"]] }],
    });
    expect(html).not.toContain("<img src=x");
    expect(html).toContain("&lt;img src=x onerror=alert(1)&gt;");
  });
});
