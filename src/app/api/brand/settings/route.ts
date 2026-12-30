/**
 * Settings → Marca (migration 072).
 *   GET → { brand_name, brand_logo, company_* } for the current account (member)
 *   PUT → save (admin). brand_logo: data URL, null to remove, omitted = keep.
 *         company_*: report header details (migration 081), empty = remove.
 */
import { NextResponse } from "next/server";
import { getCurrentAccount, requireRole, toErrorResponse } from "@/lib/auth/account";
import { COMPANY_FIELDS, COMPANY_FIELD_NAMES } from "@/lib/brand/company";
import { BRAND_NAME_MAX, parseLogoDataUrl } from "@/lib/brand/server";

export async function GET() {
  try {
    const { supabase, accountId } = await getCurrentAccount();
    const { data, error } = await supabase
      .from("accounts")
      .select("brand_name, brand_logo, company_document, company_phone, company_address")
      .eq("id", accountId)
      .maybeSingle();
    if (error) throw error;
    return NextResponse.json({
      brand_name: data?.brand_name ?? null,
      brand_logo: data?.brand_logo ?? null,
      company_document: data?.company_document ?? null,
      company_phone: data?.company_phone ?? null,
      company_address: data?.company_address ?? null,
    });
  } catch (err) {
    return toErrorResponse(err);
  }
}

export async function PUT(request: Request) {
  try {
    const { supabase, accountId } = await requireRole("admin");
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const patch: Record<string, string | null> = {};

    if ("brand_name" in body) {
      const raw = typeof body.brand_name === "string" ? body.brand_name.trim() : "";
      if (raw.length > BRAND_NAME_MAX) {
        return NextResponse.json({ error: `Nome com no máximo ${BRAND_NAME_MAX} caracteres.` }, { status: 400 });
      }
      patch.brand_name = raw || null;
    }

    for (const field of COMPANY_FIELD_NAMES) {
      if (!(field in body)) continue;
      const { label, max } = COMPANY_FIELDS[field];
      const value = body[field];
      const raw = typeof value === "string" ? value.trim() : "";
      if (raw.length > max) {
        return NextResponse.json({ error: `${label} com no máximo ${max} caracteres.` }, { status: 400 });
      }
      patch[field] = raw || null;
    }

    if ("brand_logo" in body) {
      if (body.brand_logo === null || body.brand_logo === "") {
        patch.brand_logo = null;
      } else if (typeof body.brand_logo === "string" && parseLogoDataUrl(body.brand_logo)) {
        patch.brand_logo = body.brand_logo;
      } else {
        return NextResponse.json(
          { error: "Logo inválido: use PNG, JPG, WEBP ou SVG de até 512 KB." },
          { status: 400 },
        );
      }
    }

    if (Object.keys(patch).length === 0) {
      return NextResponse.json({ error: "Nada para salvar." }, { status: 400 });
    }

    const { error } = await supabase.from("accounts").update(patch).eq("id", accountId);
    if (error) throw error;
    return NextResponse.json({ ok: true });
  } catch (err) {
    return toErrorResponse(err);
  }
}
