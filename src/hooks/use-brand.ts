"use client";

import { useEffect, useState } from "react";
import { APP_NAME } from "@/lib/brand/app-name";

export interface BrandInfo {
  name: string | null;
  logoUrl: string | null;
}

const EMPTY: BrandInfo = { name: null, logoUrl: null };
let cached: BrandInfo | null = null;
let inflight: Promise<BrandInfo> | null = null;
const listeners = new Set<(b: BrandInfo) => void>();

function load(force = false): Promise<BrandInfo> {
  if (cached && !force) return Promise.resolve(cached);
  if (!inflight || force) {
    inflight = fetch("/api/brand", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : EMPTY))
      .catch(() => EMPTY)
      .then((b: BrandInfo) => {
        cached = b;
        inflight = null;
        listeners.forEach((fn) => fn(b));
        return b;
      });
  }
  return inflight;
}

/** Re-read the brand after Settings → Marca saves, so the sidebar updates. */
export function refreshBrand(): Promise<BrandInfo> {
  return load(true);
}

function applyTitle(b: BrandInfo) {
  if (b.name && typeof document !== "undefined") {
    document.title = document.title.replaceAll(APP_NAME, b.name);
  }
}

/** White-label name/logo (Settings → Marca, or BRAND_NAME / brand/logo.*). */
export function useBrand(): BrandInfo | null {
  const [brand, setBrand] = useState<BrandInfo | null>(cached);
  useEffect(() => {
    const on = (b: BrandInfo) => {
      setBrand(b);
      applyTitle(b);
    };
    listeners.add(on);
    load().then(on);
    return () => {
      listeners.delete(on);
    };
  }, []);
  return brand;
}
