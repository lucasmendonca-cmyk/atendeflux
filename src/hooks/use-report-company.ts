"use client";

import { useEffect, useState } from "react";
import { useBrand } from "@/hooks/use-brand";
import type { ReportCompany } from "@/lib/report/print";

type Details = Pick<ReportCompany, "document" | "phone" | "address">;

/**
 * Header data for the PDF reports: name and logo as shown in the sidebar
 * (so the BRAND_NAME / brand/logo.* fallback applies too) plus the company
 * details. `ready` is false while loading, so a report can't be opened
 * without its header.
 */
export function useReportCompany(): { company: ReportCompany; ready: boolean } {
  const brand = useBrand();
  const [details, setDetails] = useState<Details | null>(null);

  useEffect(() => {
    let alive = true;
    fetch("/api/brand/settings", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null)
      .then((d) => {
        if (!alive) return;
        setDetails({
          document: d?.company_document ?? null,
          phone: d?.company_phone ?? null,
          address: d?.company_address ?? null,
        });
      });
    return () => {
      alive = false;
    };
  }, []);

  return {
    ready: brand !== null && details !== null,
    company: {
      name: brand?.name ?? null,
      // Absolute: the report opens in an about:blank tab.
      logoUrl: brand?.logoUrl ? new URL(brand.logoUrl, window.location.origin).href : null,
      document: details?.document ?? null,
      phone: details?.phone ?? null,
      address: details?.address ?? null,
    },
  };
}
