import { promises as fs } from "node:fs";
import { supabaseAdmin } from "@/lib/ai/admin-client";

// White-label branding, read at RUNTIME.
// Priority: Settings → Marca (accounts.brand_name / brand_logo, migration
// 072) → env/file fallback:
//   BRAND_NAME      — text shown in the sidebar, login and browser tab
//   BRAND_LOGO_URL  — optional https URL of the logo
//   BRAND_DIR       — folder with logo.(png|svg|webp|jpg|jpeg); default /app/brand
//                    (the docker-compose mount of ./brand)
// One install = one client, so the public endpoint uses the first account
// that has branding set.

const LOGO_FILES: Array<[string, string]> = [
  ["logo.svg", "image/svg+xml"],
  ["logo.png", "image/png"],
  ["logo.webp", "image/webp"],
  ["logo.jpg", "image/jpeg"],
  ["logo.jpeg", "image/jpeg"],
];

export const BRAND_NAME_MAX = 60;
export const BRAND_LOGO_MAX_BYTES = 512 * 1024;
const DATA_URL_RE = /^data:(image\/(?:png|jpeg|webp|svg\+xml));base64,([A-Za-z0-9+/=]+)$/;

export function brandDir(): string {
  // Plain string join (no path/cwd) keeps Next's file tracing from
  // pulling the whole project into the standalone output.
  return (process.env.BRAND_DIR || "/app/brand").replace(/\/+$/, "");
}

export async function findLogoFile(): Promise<{ file: string; mime: string; mtimeMs: number } | null> {
  const dir = brandDir();
  for (const [name, mime] of LOGO_FILES) {
    const file = `${dir}/${name}`;
    try {
      const stat = await fs.stat(/* turbopackIgnore: true */ file);
      if (stat.isFile() && stat.size > 0 && stat.size <= 2 * 1024 * 1024) {
        return { file, mime, mtimeMs: stat.mtimeMs };
      }
    } catch {
      // not present — try next
    }
  }
  return null;
}

/** Parse + validate a logo data URL. Returns null when invalid. */
export function parseLogoDataUrl(value: string): { mime: string; bytes: Buffer } | null {
  const m = DATA_URL_RE.exec(value);
  if (!m) return null;
  const bytes = Buffer.from(m[2], "base64");
  if (bytes.length === 0 || bytes.length > BRAND_LOGO_MAX_BYTES) return null;
  return { mime: m[1], bytes };
}

interface DbBrand {
  name: string | null;
  logo: string | null;
  updatedAt: string | null;
}

async function loadDbBrand(): Promise<DbBrand | null> {
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) return null;
  try {
    const { data } = await supabaseAdmin()
      .from("accounts")
      .select("brand_name, brand_logo, updated_at")
      .or("brand_name.not.is.null,brand_logo.not.is.null")
      .order("created_at", { ascending: true })
      .limit(1)
      .maybeSingle();
    if (!data) return null;
    const row = data as unknown as Record<string, string | null>;
    return {
      name: row.brand_name ?? null,
      logo: row.brand_logo ?? null,
      updatedAt: row.updated_at ?? null,
    };
  } catch {
    // column missing (migration 072 not applied) or DB unreachable
    return null;
  }
}

export interface Brand {
  name: string | null;
  logoUrl: string | null;
}

export async function loadBrand(): Promise<Brand> {
  const db = await loadDbBrand();
  const name = db?.name || process.env.BRAND_NAME?.trim().slice(0, BRAND_NAME_MAX) || null;

  let logoUrl: string | null = null;
  if (db?.logo) {
    logoUrl = `/api/brand/logo?v=${encodeURIComponent(db.updatedAt ?? "1")}`;
  } else {
    const envLogo = process.env.BRAND_LOGO_URL?.trim();
    if (envLogo && /^https:\/\//i.test(envLogo)) {
      logoUrl = envLogo;
    } else {
      const local = await findLogoFile();
      if (local) logoUrl = `/api/brand/logo?v=${Math.floor(local.mtimeMs)}`;
    }
  }
  return { name, logoUrl };
}

/** Logo bytes for /api/brand/logo: DB first, then the brand folder. */
export async function loadLogoBytes(): Promise<{ mime: string; bytes: Uint8Array } | null> {
  const db = await loadDbBrand();
  if (db?.logo) {
    const parsed = parseLogoDataUrl(db.logo);
    if (parsed) return { mime: parsed.mime, bytes: new Uint8Array(parsed.bytes) };
  }
  const file = await findLogoFile();
  if (!file) return null;
  const body = await fs.readFile(/* turbopackIgnore: true */ file.file);
  return { mime: file.mime, bytes: new Uint8Array(body) };
}
