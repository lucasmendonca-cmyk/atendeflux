/**
 * Settings → Membros da equipe → "O que os agentes veem" (migration 075).
 *   GET → { agent_visibility } (member)
 *   PUT → save (admin)
 */
import { NextResponse } from "next/server";
import { getCurrentAccount, requireRole, toErrorResponse } from "@/lib/auth/account";
import { AGENT_VISIBILITY, isAgentVisibility } from "@/lib/auth/agent-visibility";

export async function GET() {
  try {
    const { supabase, accountId } = await getCurrentAccount();
    const { data, error } = await supabase
      .from("accounts")
      .select("agent_visibility")
      .eq("id", accountId)
      .maybeSingle();
    if (error) throw error;
    const v = data?.agent_visibility;
    return NextResponse.json({ agent_visibility: isAgentVisibility(v) ? v : "all" });
  } catch (err) {
    return toErrorResponse(err);
  }
}

export async function PUT(request: Request) {
  try {
    const { supabase, accountId } = await requireRole("admin");
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    if (!isAgentVisibility(body.agent_visibility)) {
      return NextResponse.json(
        { error: `Use um destes: ${AGENT_VISIBILITY.join(", ")}` },
        { status: 400 },
      );
    }
    const { error } = await supabase
      .from("accounts")
      .update({ agent_visibility: body.agent_visibility })
      .eq("id", accountId);
    if (error) throw error;
    return NextResponse.json({ ok: true });
  } catch (err) {
    return toErrorResponse(err);
  }
}
