/**
 * Número do CRM usado nos links de origem (migration 080).
 *   GET → número salvo (membros)
 *   PUT → salvar (gerente)
 */
import { NextResponse } from "next/server";
import { getCurrentAccount, requireRole, toErrorResponse } from "@/lib/auth/account";
import { cleanPhone } from "@/lib/lead-source/link";

export async function GET() {
  try {
    const { supabase, accountId } = await getCurrentAccount();
    const { data, error } = await supabase
      .from("accounts")
      .select("lead_link_phone")
      .eq("id", accountId)
      .maybeSingle();
    if (error) throw error;
    return NextResponse.json({ phone: (data?.lead_link_phone as string | null) ?? "" });
  } catch (err) {
    return toErrorResponse(err);
  }
}

export async function PUT(request: Request) {
  try {
    const { supabase, accountId } = await requireRole("admin");
    const body = (await request.json().catch(() => ({}))) as { phone?: unknown };
    const phone = cleanPhone(typeof body.phone === "string" ? body.phone : "");
    if (phone && (phone.length < 10 || phone.length > 15)) {
      return NextResponse.json({ error: "Número inválido: use DDI + DDD + número, ex.: 5531999998888." }, { status: 400 });
    }
    const { error } = await supabase
      .from("accounts")
      .update({ lead_link_phone: phone || null })
      .eq("id", accountId);
    if (error) throw error;
    return NextResponse.json({ phone });
  } catch (err) {
    return toErrorResponse(err);
  }
}
