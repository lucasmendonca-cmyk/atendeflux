/**
 * Printable (PDF) version of a report, with the company header from
 * Settings → Marca. It is a standalone document with its own light A4
 * styles, so the dashboard theme and scroll containers don't affect it.
 */

export interface ReportCompany {
  name: string | null;
  logoUrl: string | null;
  document: string | null;
  phone: string | null;
  address: string | null;
}

export interface ReportTable {
  title?: string;
  /** Columns are left-aligned unless listed in `numeric`. */
  headers: string[];
  numeric?: number[];
  rows: (string | number | null)[][];
  footer?: (string | number | null)[];
}

export interface ReportDoc {
  /** Browsers suggest it as the PDF file name. */
  fileName: string;
  title: string;
  /** Period, filters, goal: one line each. */
  details: string[];
  tables: ReportTable[];
  company: ReportCompany;
  generatedAt: string;
}

const ENTITIES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const esc = (v: string | number | null) => (v === null ? "" : String(v).replace(/[&<>"']/g, (c) => ENTITIES[c]));

const CSS = `
@page { size: A4 landscape; margin: 12mm; }
* { box-sizing: border-box; }
body { margin: 0 auto; max-width: 273mm; padding: 16px; background: #fff; color: #1a1a1a; font: 12px/1.45 system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif; }
.actions { display: flex; justify-content: flex-end; margin-bottom: 12px; }
.actions button { padding: 8px 14px; border: 1px solid #999; border-radius: 6px; background: #fff; color: #1a1a1a; font: inherit; cursor: pointer; }
header { display: flex; align-items: center; gap: 16px; padding-bottom: 12px; border-bottom: 2px solid #1a1a1a; }
header img { display: block; max-width: 60mm; max-height: 20mm; object-fit: contain; }
.company { font-size: 18px; font-weight: 700; }
.contact { color: #555; }
h1 { margin: 16px 0 2px; font-size: 16px; }
h2 { margin: 20px 0 6px; font-size: 13px; break-after: avoid; }
.details { color: #555; }
table { width: 100%; margin-top: 10px; border-collapse: collapse; }
thead { display: table-header-group; }
tfoot { display: table-row-group; font-weight: 600; }
tr { break-inside: avoid; }
th, td { padding: 5px 8px; border-bottom: 1px solid #ddd; text-align: left; overflow-wrap: anywhere; }
th { border-bottom-color: #888; font-size: 11px; overflow-wrap: normal; }
.n { text-align: right; font-variant-numeric: tabular-nums; }
@media screen { .table { overflow-x: auto; } }
@media print { body { max-width: none; padding: 0; } .actions { display: none; } }
`;

function tableHtml(t: ReportTable): string {
  const cells = (tag: "th" | "td", row: (string | number | null)[]) =>
    `<tr>${row.map((v, i) => `<${tag}${t.numeric?.includes(i) ? ' class="n"' : ""}>${esc(v)}</${tag}>`).join("")}</tr>`;
  return [
    t.title ? `<h2>${esc(t.title)}</h2>` : "",
    `<div class="table"><table><thead>${cells("th", t.headers)}</thead>`,
    `<tbody>${t.rows.map((r) => cells("td", r)).join("")}</tbody>`,
    t.footer ? `<tfoot>${cells("td", t.footer)}</tfoot>` : "",
    "</table></div>",
  ].join("");
}

export function buildReportHtml(doc: ReportDoc): string {
  const c = doc.company;
  const contact = [c.document && `CNPJ: ${c.document}`, c.phone && `Tel.: ${c.phone}`].filter(Boolean).join(" · ");
  const info = [
    c.name ? `<div class="company">${esc(c.name)}</div>` : "",
    contact ? `<div class="contact">${esc(contact)}</div>` : "",
    c.address ? `<div class="contact">${esc(c.address)}</div>` : "",
  ].join("");
  const logo = c.logoUrl ? `<img src="${esc(c.logoUrl)}" alt="">` : "";
  const header = logo || info ? `<header>${logo}<div>${info}</div></header>` : "";
  return `<!DOCTYPE html>
<html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(doc.fileName)}</title><style>${CSS}</style></head>
<body><div class="actions"><button type="button" id="print">Imprimir / salvar PDF</button></div>
${header}<h1>${esc(doc.title)}</h1>
${[...doc.details, `Gerado em ${doc.generatedAt}`].map((d) => `<div class="details">${esc(d)}</div>`).join("")}
${doc.tables.map(tableHtml).join("\n")}</body></html>`;
}

/**
 * Open the report in a new tab and call the print dialog once the logo has
 * loaded. Must run directly in a click handler, or the browser blocks the
 * tab; returns false when it was blocked.
 */
export function openReport(doc: ReportDoc): boolean {
  const win = window.open("", "_blank");
  if (!win) return false;
  win.document.open();
  win.document.write(buildReportHtml(doc));
  win.document.close();
  win.document.getElementById("print")?.addEventListener("click", () => win.print());
  const print = () => win.setTimeout(() => win.print(), 100);
  const img = win.document.querySelector("img");
  if (!img || img.complete) {
    print();
  } else {
    img.addEventListener("load", print, { once: true });
    img.addEventListener(
      "error",
      () => {
        img.remove();
        print();
      },
      { once: true },
    );
  }
  return true;
}
