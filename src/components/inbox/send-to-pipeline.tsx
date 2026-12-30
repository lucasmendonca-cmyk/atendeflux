"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { GitBranch, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { createClient } from "@/lib/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { canSendMessages } from "@/lib/auth/roles";
import { cn } from "@/lib/utils";
import type { Contact } from "@/types";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

/** Fired after a deal is created here so the contact panel can refetch. */
export const DEALS_CHANGED_EVENT = "wacrm:deals-changed";

interface PipelineOption {
  id: string;
  name: string;
  stages: { id: string; name: string; position: number }[];
}
interface Seller {
  id: string;
  name: string;
}

const selectClass =
  "h-8 w-full rounded-md border border-border bg-muted px-2 text-sm text-foreground outline-none focus:border-primary";

/**
 * Small popup inside a conversation: pipeline/stage, seller, value and the
 * deal name (pre-filled with the contact's name or phone), then "Enviar".
 */
export function SendToPipeline({
  contact,
  conversationId,
  className,
}: {
  contact: Contact;
  conversationId?: string | null;
  className?: string;
}) {
  const router = useRouter();
  const { accountId, accountRole, defaultCurrency, profile, canManageMembers } = useAuth();
  const allowed = accountRole ? canSendMessages(accountRole) : false;

  const [open, setOpen] = useState(false);
  const [pipelines, setPipelines] = useState<PipelineOption[] | null>(null);
  const [sellers, setSellers] = useState<Seller[]>([]);
  const [target, setTarget] = useState(""); // "<pipelineId>|<stageId>"
  const [seller, setSeller] = useState("");
  const [value, setValue] = useState("");
  const [title, setTitle] = useState("");
  const [saving, setSaving] = useState(false);

  const defaultTitle = contact.name || contact.phone || "";

  async function onOpenChange(next: boolean) {
    setOpen(next);
    if (!next) return;
    setTitle(defaultTitle);
    setValue("");
    setSeller(profile?.id ?? "");
    const supabase = createClient();
    const [{ data: pl }, { data: pr }] = await Promise.all([
      supabase
        .from("pipelines")
        .select("id, name, pipeline_stages(id, name, position)")
        .order("created_at", { ascending: true }),
      supabase.from("profiles").select("id, full_name, email").order("full_name"),
    ]);
    const list: PipelineOption[] = (pl ?? []).map((p) => ({
      id: p.id as string,
      name: p.name as string,
      stages: [...((p.pipeline_stages as PipelineOption["stages"]) ?? [])].sort(
        (a, b) => a.position - b.position,
      ),
    }));
    setPipelines(list);
    setSellers(
      (pr ?? [])
        // Agents can only put themselves as the seller (migration 075).
        .filter((p) => canManageMembers || p.id === profile?.id)
        .map((p) => ({
        id: p.id as string,
        name: (p.full_name as string) || (p.email as string) || "—",
      })),
    );
    const first = list.find((p) => p.stages.length > 0);
    setTarget((cur) => cur || (first ? `${first.id}|${first.stages[0].id}` : ""));
  }

  async function send() {
    const [pipelineId, stageId] = target.split("|");
    const pipeline = pipelines?.find((p) => p.id === pipelineId);
    const stage = pipeline?.stages.find((s) => s.id === stageId);
    if (!pipeline || !stage || !accountId) {
      toast.error("Escolha o pipeline.");
      return;
    }
    if (!title.trim()) {
      toast.error("Informe o nome do card.");
      return;
    }
    setSaving(true);
    try {
      const supabase = createClient();
      const { data: existing } = await supabase
        .from("deals")
        .select("id")
        .eq("contact_id", contact.id)
        .eq("pipeline_id", pipeline.id)
        .eq("status", "open")
        .limit(1);
      if (existing && existing.length > 0) {
        toast.info(`Já está no pipeline ${pipeline.name}.`);
        return;
      }
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session?.user) throw new Error("Sessão expirada");
      const { error } = await supabase.from("deals").insert({
        account_id: accountId,
        user_id: session.user.id,
        pipeline_id: pipeline.id,
        stage_id: stage.id,
        contact_id: contact.id,
        conversation_id: conversationId ?? null,
        title: title.trim(),
        value: parseFloat(value.replace(",", ".")) || 0,
        currency: defaultCurrency,
        assigned_to: seller || null,
        status: "open",
      });
      if (error) throw error;
      window.dispatchEvent(new CustomEvent(DEALS_CHANGED_EVENT, { detail: { contactId: contact.id } }));
      setOpen(false);
      toast.success(`Enviado para ${pipeline.name} → ${stage.name}`, {
        action: { label: "Abrir", onClick: () => router.push("/pipelines") },
      });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Falha ao enviar para o pipeline");
    } finally {
      setSaving(false);
    }
  }

  if (!allowed) return null;

  return (
    <Popover open={open} onOpenChange={(next) => void onOpenChange(next)}>
      <PopoverTrigger
        title="Enviar para pipeline"
        className={cn(
          "inline-flex h-7 items-center justify-center gap-1 rounded-md px-2 text-xs text-muted-foreground hover:bg-muted hover:text-foreground",
          className,
        )}
      >
        <GitBranch className="h-3 w-3" />
        <span className="hidden sm:inline">Pipeline</span>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72 gap-3 p-3">
        <p className="text-sm font-semibold">Enviar para pipeline</p>
        {pipelines === null ? (
          <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
        ) : pipelines.length === 0 ? (
          <Link href="/pipelines" className="text-sm text-primary">
            Nenhum pipeline. Criar um →
          </Link>
        ) : (
          <>
            <div className="grid gap-1">
              <Label className="text-xs text-muted-foreground">Pipeline / etapa</Label>
              <select value={target} onChange={(e) => setTarget(e.target.value)} className={selectClass}>
                {pipelines.map((p) => (
                  <optgroup key={p.id} label={p.name}>
                    {p.stages.map((s) => (
                      <option key={s.id} value={`${p.id}|${s.id}`}>
                        {s.name}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </div>
            <div className="grid gap-1">
              <Label className="text-xs text-muted-foreground">Vendedor</Label>
              <select value={seller} onChange={(e) => setSeller(e.target.value)} className={selectClass}>
                <option value="">Sem responsável</option>
                {sellers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid gap-1">
              <Label className="text-xs text-muted-foreground">Valor</Label>
              <Input
                inputMode="decimal"
                value={value}
                onChange={(e) => setValue(e.target.value)}
                placeholder="0,00"
                className="h-8 bg-muted"
              />
            </div>
            <div className="grid gap-1">
              <Label className="text-xs text-muted-foreground">Nome do card</Label>
              <Input value={title} onChange={(e) => setTitle(e.target.value)} className="h-8 bg-muted" />
            </div>
            <Button size="sm" onClick={() => void send()} disabled={saving || !target}>
              {saving ? <Loader2 className="mr-2 h-3 w-3 animate-spin" /> : null}
              Enviar
            </Button>
          </>
        )}
      </PopoverContent>
    </Popover>
  );
}
