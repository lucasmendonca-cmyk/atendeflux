'use client';

import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Bot, Loader2 } from 'lucide-react';
import { useAuth } from '@/hooks/use-auth';
import { canEditSettings } from '@/lib/auth/roles';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { CardToggle } from './card-toggle';

interface Stage {
  id: string;
  name: string;
}
interface Pipeline {
  id: string;
  name: string;
  stages: Stage[];
}

interface Settings {
  admin_phone: string | null;
  human_idle_minutes: number;
  reminder_interval_minutes: number;
  reminder_max: number;
  handoff_alert_template: string;
  handoff_customer_message: string;
  busy_message: string;
  kanban_enabled: boolean;
  reply_when_assigned: boolean;
  default_pipeline_id: string | null;
  allowed_stage_ids: string[];
}

function Row({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
      <div className="min-w-0">
        <Label>{label}</Label>
        {hint && <p className="text-muted-foreground text-xs">{hint}</p>}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

/**
 * Settings for the WhatsApp bot (migration 071): admin number + handoff
 * alerts/reminders, human-inactivity window, messages and which Kanban
 * stages the bot may move cards to.
 */
export function BotSettingsCard() {
  const { accountRole } = useAuth();
  const canEdit = accountRole ? canEditSettings(accountRole) : false;

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [s, setS] = useState<Settings | null>(null);
  // null até carregar: recolhido se já configurado. Depois, só o clique muda.
  const [open, setOpen] = useState<boolean | null>(null);
  const [pipelines, setPipelines] = useState<Pipeline[]>([]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/bot/settings');
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Falha ao carregar');
      setS(data.settings);
      setOpen((o) => o ?? !data.settings?.admin_phone);
      setPipelines(data.pipelines ?? []);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Falha ao carregar as configurações do bot');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading || !s) {
    return (
      <Card>
        <CardContent className="text-muted-foreground flex items-center gap-2 py-6 text-sm">
          <Loader2 className="h-4 w-4 animate-spin" /> Carregando bot…
        </CardContent>
      </Card>
    );
  }

  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => setS({ ...s, [k]: v });
  const disabled = !canEdit || saving;
  const showBody = open ?? true;
  const pipelineId = s.default_pipeline_id ?? pipelines[0]?.id ?? null;
  const stages = pipelines.find((p) => p.id === pipelineId)?.stages ?? [];

  const toggleStage = (id: string) => {
    const has = s.allowed_stage_ids.includes(id);
    set('allowed_stage_ids', has ? s.allowed_stage_ids.filter((x) => x !== id) : [...s.allowed_stage_ids, id]);
  };

  const save = async () => {
    setSaving(true);
    try {
      const res = await fetch('/api/bot/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...s, default_pipeline_id: pipelineId }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Falha ao salvar');
      toast.success('Configurações do bot salvas');
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Falha ao salvar');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between gap-2">
          <CardTitle className="flex items-center gap-2 text-base">
            <Bot className="h-4 w-4" /> Bot do WhatsApp
          </CardTitle>
          <CardToggle open={showBody} onToggle={setOpen} label="Bot do WhatsApp" />
        </div>
        <CardDescription>
          {showBody
            ? 'Aviso para o seu número, retomada do bot e movimentação do Kanban.'
            : `Avisos no seu número: ${s.admin_phone ? 'sim' : 'não'} · Kanban: ${s.kanban_enabled ? 'ligado' : 'desligado'}`}
        </CardDescription>
      </CardHeader>
      {showBody && (
        <CardContent className="space-y-6">
          {/* Handoff */}
          <section className="space-y-4">
            <h3 className="text-sm font-semibold">Atendimento humano</h3>
            <div className="space-y-1">
              <Label htmlFor="bot-admin">Seu número principal (recebe avisos e comandos)</Label>
              <Input
                id="bot-admin"
                inputMode="tel"
                placeholder="5531999999999"
                value={s.admin_phone ?? ''}
                onChange={(e) => set('admin_phone', e.target.value)}
                disabled={disabled}
              />
              <p className="text-muted-foreground text-xs">
                Com DDI e DDD, só números. Responda citando o alerta: texto vai para o cliente, #bot devolve ao bot,
                #pausar, #status, #ajuda.
              </p>
            </div>
            <Row
              label="Bot continua em conversas atribuídas"
              hint="Atribuir a conversa a alguém não cala o bot. A pausa depois da sua resposta continua valendo."
            >
              <Switch
                checked={s.reply_when_assigned !== false}
                onCheckedChange={(v) => set('reply_when_assigned', v)}
                disabled={disabled}
              />
            </Row>
            <Row
              label="Minutos sem resposta sua até o bot voltar"
              hint="Conta a partir da sua última resposta (celular, CRM ou relay). 0 = só volta com #bot."
            >
              <Input
                type="number"
                min={0}
                max={10080}
                className="w-24"
                value={s.human_idle_minutes}
                onChange={(e) => set('human_idle_minutes', Math.max(0, Math.floor(Number(e.target.value) || 0)))}
                disabled={disabled}
              />
            </Row>
            <Row label="Lembrete a cada (minutos)">
              <Input
                type="number"
                min={1}
                max={1440}
                className="w-24"
                value={s.reminder_interval_minutes}
                onChange={(e) => set('reminder_interval_minutes', Math.max(1, Math.floor(Number(e.target.value) || 1)))}
                disabled={disabled}
              />
            </Row>
            <Row label="Quantidade de lembretes" hint="Param quando alguém responde o cliente.">
              <Input
                type="number"
                min={0}
                max={50}
                className="w-24"
                value={s.reminder_max}
                onChange={(e) => set('reminder_max', Math.max(0, Math.floor(Number(e.target.value) || 0)))}
                disabled={disabled}
              />
            </Row>
            <div className="space-y-1">
              <Label htmlFor="bot-alert">
                Texto do aviso ({'{nome}'} e {'{telefone}'} viram os dados do cliente)
              </Label>
              <Input
                id="bot-alert"
                value={s.handoff_alert_template}
                onChange={(e) => set('handoff_alert_template', e.target.value)}
                disabled={disabled}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="bot-handoff-msg">Mensagem ao cliente quando pede humano</Label>
              <Textarea
                id="bot-handoff-msg"
                rows={2}
                value={s.handoff_customer_message}
                onChange={(e) => set('handoff_customer_message', e.target.value)}
                disabled={disabled}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="bot-busy">Mensagem quando você manda #bot (todos ocupados)</Label>
              <Textarea
                id="bot-busy"
                rows={3}
                value={s.busy_message}
                onChange={(e) => set('busy_message', e.target.value)}
                disabled={disabled}
              />
            </div>
          </section>

          {/* Kanban */}
          <section className="space-y-4">
            <h3 className="text-sm font-semibold">Kanban</h3>
            <Row
              label="Bot pode mover cards"
              hint="O bot cria/move o card do contato conforme as regras do seu prompt."
            >
              <Switch
                checked={s.kanban_enabled}
                onCheckedChange={(v) => set('kanban_enabled', v)}
                disabled={disabled}
              />
            </Row>
            {pipelines.length === 0 ? (
              <p className="text-muted-foreground text-xs">Crie um pipeline em Pipelines para liberar esta opção.</p>
            ) : (
              <>
                <div className="space-y-1">
                  <Label htmlFor="bot-pipeline">Pipeline</Label>
                  <select
                    id="bot-pipeline"
                    className="bg-background h-9 w-full rounded-md border px-3 text-sm"
                    value={pipelineId ?? ''}
                    onChange={(e) => setS({ ...s, default_pipeline_id: e.target.value, allowed_stage_ids: [] })}
                    disabled={disabled || !s.kanban_enabled}
                  >
                    {pipelines.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-2">
                  <Label>Etapas que o bot pode usar (nenhuma marcada = todas)</Label>
                  <div className="flex flex-wrap gap-2">
                    {stages.map((st) => (
                      <label
                        key={st.id}
                        className="flex cursor-pointer items-center gap-2 rounded-md border px-3 py-1.5 text-sm"
                      >
                        <input
                          type="checkbox"
                          checked={s.allowed_stage_ids.includes(st.id)}
                          onChange={() => toggleStage(st.id)}
                          disabled={disabled || !s.kanban_enabled}
                        />
                        {st.name}
                      </label>
                    ))}
                  </div>
                  <p className="text-muted-foreground text-xs">
                    No prompt, diga quando mover. Ex.: “Quando pedir orçamento, mova para Proposta”.
                  </p>
                </div>
              </>
            )}
          </section>

          {canEdit && (
            <div className="flex justify-end">
              <Button onClick={save} disabled={saving}>
                {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Salvar bot
              </Button>
            </div>
          )}
        </CardContent>
      )}
    </Card>
  );
}
