'use client';

import { useCallback, useEffect, useState } from 'react';
import { Check, Copy, Loader2, Plus, Save, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useAuth } from '@/hooks/use-auth';
import { createClient } from '@/lib/supabase/client';
import { leadLink, type LeadSource } from '@/lib/lead-source/link';

/**
 * Configurações → Origens (migration 080): canais do lead, cada um com um
 * texto pronto. O link wa.me leva esse texto; o CRM reconhece na 1ª
 * mensagem e marca a origem. Sem reconhecimento, o vendedor escolhe à mão.
 */
export function LeadSourcesSettings() {
  const { accountId, canEditSettings } = useAuth();
  const [sources, setSources] = useState<LeadSource[] | null>(null);
  const [phone, setPhone] = useState('');
  const [savedPhone, setSavedPhone] = useState('');
  const [savingPhone, setSavingPhone] = useState(false);
  const [newName, setNewName] = useState('');
  const [newCode, setNewCode] = useState('');
  const [copied, setCopied] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!accountId) return;
    const [{ data }, res] = await Promise.all([
      createClient()
        .from('lead_sources')
        .select('id, name, code, position')
        .eq('account_id', accountId)
        .order('position')
        .order('name'),
      fetch('/api/account/lead-link-phone', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)),
    ]);
    setSources((data ?? []) as LeadSource[]);
    setPhone(res?.phone ?? '');
    setSavedPhone(res?.phone ?? '');
  }, [accountId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const savePhone = async () => {
    setSavingPhone(true);
    const res = await fetch('/api/account/lead-link-phone', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone }),
    });
    const d = await res.json().catch(() => ({}));
    setSavingPhone(false);
    if (!res.ok) return toast.error(d.error ?? 'Não foi possível salvar');
    setPhone(d.phone ?? '');
    setSavedPhone(d.phone ?? '');
    toast.success('Número salvo');
  };

  const add = async () => {
    if (!accountId || !newName.trim()) return;
    setBusy('new');
    const { error } = await createClient()
      .from('lead_sources')
      .insert({
        account_id: accountId,
        name: newName.trim(),
        code: newCode.trim() || null,
        position: (sources?.length ?? 0) + 1,
      });
    setBusy(null);
    if (error) return toast.error(error.code === '23505' ? 'Já existe uma origem com esse nome' : error.message);
    setNewName('');
    setNewCode('');
    void load();
  };

  const update = async (s: LeadSource, patch: Partial<LeadSource>) => {
    setBusy(s.id);
    const { error } = await createClient().from('lead_sources').update(patch).eq('id', s.id);
    setBusy(null);
    if (error) return toast.error(error.code === '23505' ? 'Já existe uma origem com esse nome' : error.message);
    toast.success('Origem salva');
    void load();
  };

  const remove = async (s: LeadSource) => {
    setBusy(s.id);
    const { error } = await createClient().from('lead_sources').delete().eq('id', s.id);
    setBusy(null);
    if (error) return toast.error(error.message);
    toast.success(`"${s.name}" removida. Contatos com essa origem ficam sem origem.`);
    void load();
  };

  const copy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(id);
      setTimeout(() => setCopied(null), 1500);
    } catch {
      toast.error('Não foi possível copiar');
    }
  };

  const disabled = !canEditSettings;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Origem do lead</CardTitle>
        <CardDescription>
          Cada canal tem um link do WhatsApp com um texto pronto. Quando o cliente manda esse texto na
          primeira mensagem, o CRM marca a origem sozinho. Se não reconhecer, o vendedor escolhe a origem
          na conversa.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        <div className="space-y-1.5">
          <Label htmlFor="lead-phone">Número do CRM (para os links)</Label>
          <div className="flex flex-wrap gap-2">
            <Input
              id="lead-phone"
              className="max-w-xs"
              inputMode="tel"
              placeholder="5531999998888"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              disabled={disabled}
            />
            <Button onClick={savePhone} disabled={disabled || savingPhone || phone === savedPhone} size="sm">
              {savingPhone ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />} Salvar
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">DDI + DDD + número do WhatsApp conectado ao CRM.</p>
        </div>

        {!sources ? (
          <Loader2 className="size-5 animate-spin text-primary" />
        ) : (
          <div className="space-y-3">
            {sources.map((s) => (
              <SourceRow
                key={s.id}
                source={s}
                link={leadLink(savedPhone, s.code)}
                copied={copied === s.id}
                busy={busy === s.id}
                disabled={disabled}
                onCopy={(text) => copy(s.id, text)}
                onSave={(patch) => update(s, patch)}
                onRemove={() => remove(s)}
              />
            ))}
            {sources.length === 0 && (
              <p className="text-sm text-muted-foreground">Nenhuma origem cadastrada.</p>
            )}
          </div>
        )}

        {!disabled && (
          <div className="grid gap-2 rounded-lg border border-dashed border-border p-3 sm:grid-cols-[1fr_2fr_auto]">
            <Input placeholder="Nova origem (ex.: YouTube)" value={newName} onChange={(e) => setNewName(e.target.value)} />
            <Input
              placeholder="Texto pronto (ex.: Olá! Vim pelo YouTube)"
              value={newCode}
              onChange={(e) => setNewCode(e.target.value)}
            />
            <Button onClick={add} disabled={!newName.trim() || busy === 'new'} size="sm">
              <Plus className="size-4" /> Adicionar
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function SourceRow({
  source,
  link,
  copied,
  busy,
  disabled,
  onCopy,
  onSave,
  onRemove,
}: {
  source: LeadSource;
  link: string | null;
  copied: boolean;
  busy: boolean;
  disabled: boolean;
  onCopy: (text: string) => void;
  onSave: (patch: Partial<LeadSource>) => void;
  onRemove: () => void;
}) {
  const [name, setName] = useState(source.name);
  const [code, setCode] = useState(source.code ?? '');
  const dirty = name.trim() !== source.name || (code.trim() || null) !== source.code;

  return (
    <div className="space-y-2 rounded-lg border border-border p-3">
      <div className="grid gap-2 sm:grid-cols-[1fr_2fr_auto]">
        <Input value={name} onChange={(e) => setName(e.target.value)} disabled={disabled} aria-label="Nome da origem" />
        <Input
          value={code}
          onChange={(e) => setCode(e.target.value)}
          placeholder="Sem texto pronto (só manual)"
          disabled={disabled}
          aria-label="Texto pronto"
        />
        <div className="flex gap-1">
          <Button
            size="sm"
            variant="outline"
            disabled={disabled || busy || !dirty || !name.trim()}
            onClick={() => onSave({ name: name.trim(), code: code.trim() || null })}
            aria-label="Salvar origem"
          >
            {busy ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}
          </Button>
          <Button size="sm" variant="ghost" disabled={disabled || busy} onClick={onRemove} aria-label="Remover origem">
            <Trash2 className="size-4" />
          </Button>
        </div>
      </div>
      {source.code && (
        <div className="flex items-center gap-2 text-xs">
          {link ? (
            <>
              <code className="min-w-0 flex-1 truncate rounded bg-muted px-2 py-1 text-muted-foreground">{link}</code>
              <Button size="sm" variant="ghost" onClick={() => onCopy(link)} className="h-7">
                {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />} Copiar link
              </Button>
            </>
          ) : (
            <span className="text-muted-foreground">Salve o número do CRM acima para gerar o link.</span>
          )}
        </div>
      )}
    </div>
  );
}
