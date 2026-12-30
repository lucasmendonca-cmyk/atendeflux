'use client';

import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { CheckCircle2, LifeBuoy, Loader2, Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  AI_CATALOG,
  describeAiSelection,
  findCatalogProvider,
  sameAiEndpoint,
  type AiSelection,
} from '@/lib/ai/catalog';
import { AiKeyField } from './ai-key-field';
import { AiKeyLink, AiModelPicker } from './ai-model-picker';
import { CardToggle } from './card-toggle';

interface Fallback {
  configured: boolean;
  enabled: boolean;
  base_url: string;
  model: string;
  has_key: boolean;
}

const EMPTY: Fallback = {
  configured: false,
  enabled: true,
  base_url: AI_CATALOG[0].baseUrl,
  model: AI_CATALOG[0].models[0].id,
  has_key: false,
};

async function call(url: string, init?: RequestInit) {
  const res = await fetch(url, init);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Não foi possível concluir. Tente de novo.');
  return data;
}

const json = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

/** Secondary AI: one button until it's added, then its own small form. */
export function AiFallbackCard({ canEdit, canReveal }: { canEdit: boolean; canReveal: boolean }) {
  const [saved, setSaved] = useState<Fallback | null>(null);
  const [form, setForm] = useState<Fallback>(EMPTY);
  const [open, setOpen] = useState(false);
  // Já configurada, abre recolhida; depois, só o clique muda.
  const [expanded, setExpanded] = useState(false);
  const [key, setKey] = useState('');
  // Remonta o campo da chave (ver AiKeyField).
  const [keyFieldVersion, setKeyFieldVersion] = useState(0);
  const [loadFailed, setLoadFailed] = useState(false);
  const [busy, setBusy] = useState<'save' | 'test' | 'remove' | null>(null);

  const load = useCallback(async () => {
    setLoadFailed(false);
    try {
      const data = (await call('/api/ai/fallback')) as Fallback;
      setSaved(data);
      setForm(data.configured ? data : EMPTY);
      setOpen(data.configured);
      setKey('');
      setKeyFieldVersion((v) => v + 1);
    } catch {
      setLoadFailed(true);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const disabled = !canEdit || busy !== null;
  // The stored key only belongs to the endpoint it was saved with.
  const selection: AiSelection = {
    provider: 'openai_compatible',
    baseUrl: form.base_url,
    model: form.model,
  };
  const keepsStoredKey =
    Boolean(saved?.has_key) &&
    sameAiEndpoint(selection, { provider: 'openai_compatible', baseUrl: saved?.base_url ?? '' });
  const payload = () => ({
    enabled: form.enabled,
    base_url: form.base_url.trim(),
    model: form.model.trim(),
    ...(key.trim() ? { api_key: key.trim() } : {}),
  });

  const run = async (action: 'save' | 'test' | 'remove', fn: () => Promise<unknown>, ok: string) => {
    // Provedores do menu com link de chave não funcionam sem ela.
    if (action !== 'remove' && findCatalogProvider(selection).keyUrl && !keepsStoredKey && !key.trim()) {
      toast.error('Cole a chave da IA secundária.');
      return;
    }
    setBusy(action);
    try {
      await fn();
      toast.success(ok);
      if (action !== 'test') await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Não foi possível concluir. Tente de novo.');
    } finally {
      setBusy(null);
    }
  };

  const handleSelection = (next: AiSelection) => {
    // Uma chave digitada para um provedor nunca segue para outro.
    if (findCatalogProvider(next).id !== findCatalogProvider(selection).id) {
      setKey('');
      setKeyFieldVersion((v) => v + 1);
    }
    setForm({ ...form, base_url: next.baseUrl, model: next.model });
  };

  const spinner = (action: typeof busy) => (busy === action ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null);

  const collapsible = Boolean(saved?.configured) && !loadFailed;
  const showBody = !collapsible || expanded;

  return (
    <Card className={showBody ? undefined : 'self-start'}>
      <CardHeader>
        <div className="flex items-center justify-between gap-2">
          <CardTitle className="flex items-center gap-2 text-base">
            <LifeBuoy className="text-primary h-4 w-4" /> IA secundária
          </CardTitle>
          {collapsible && <CardToggle open={expanded} onToggle={setExpanded} label="IA secundária" />}
        </div>
        <CardDescription className={showBody ? undefined : 'truncate'}>
          {showBody || !saved
            ? 'Assume se a principal falhar ou demorar mais de 15 segundos.'
            : `${describeAiSelection({ provider: 'openai_compatible', baseUrl: saved.base_url, model: saved.model })} · ${saved.enabled ? 'ligada' : 'desligada'}`}
        </CardDescription>
      </CardHeader>
      {showBody && (
        <CardContent className="flex flex-1 flex-col gap-3">
          {loadFailed ? (
            <div className="text-muted-foreground flex flex-wrap items-center gap-3 text-sm">
              Não foi possível carregar a IA secundária.
              <Button type="button" variant="outline" size="sm" onClick={() => void load()}>
                Tentar de novo
              </Button>
            </div>
          ) : !saved ? (
            <p className="text-muted-foreground flex items-center gap-2 text-sm">
              <Loader2 className="h-4 w-4 animate-spin" /> Carregando…
            </p>
          ) : !open ? (
            <Button
              type="button"
              variant="outline"
              className="self-start"
              onClick={() => {
                setOpen(true);
                setExpanded(true);
              }}
              disabled={disabled}
            >
              <Plus className="mr-2 h-4 w-4" /> Adicionar IA secundária
            </Button>
          ) : (
            <>
              <AiModelPicker
                idPrefix="ai-fb"
                value={selection}
                onChange={handleSelection}
                exclude={['openai', 'anthropic']}
                disabled={disabled}
              />
              <div className="space-y-2">
                <Label htmlFor="ai-fb-key">Chave (o Ollama não precisa)</Label>
                <AiKeyField
                  key={keyFieldVersion}
                  id="ai-fb-key"
                  value={key}
                  onChange={setKey}
                  stored={keepsStoredKey}
                  canReveal={canReveal}
                  revealUrl="/api/ai/fallback/key"
                  disabled={disabled}
                />
                {!keepsStoredKey && <AiKeyLink value={selection} />}
              </div>
              <div className="flex items-center justify-between gap-4">
                <Label htmlFor="ai-fb-enabled">Usar a IA secundária</Label>
                <Switch
                  id="ai-fb-enabled"
                  checked={form.enabled}
                  onCheckedChange={(enabled) => setForm({ ...form, enabled })}
                  disabled={disabled}
                />
              </div>
              {canEdit && (
                <div className="mt-auto flex flex-wrap items-center justify-between gap-2">
                  {saved.configured ? (
                    <Button
                      type="button"
                      variant="ghost"
                      className="text-destructive hover:text-destructive"
                      onClick={() =>
                        run('remove', () => call('/api/ai/fallback', { method: 'DELETE' }), 'IA secundária removida.')
                      }
                      disabled={disabled}
                    >
                      {spinner('remove') ?? <Trash2 className="mr-2 h-4 w-4" />}
                      Remover
                    </Button>
                  ) : (
                    <Button type="button" variant="ghost" onClick={() => void load()} disabled={disabled}>
                      Cancelar
                    </Button>
                  )}
                  <div className="flex gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() =>
                        run(
                          'test',
                          () => call('/api/ai/fallback/test', json('POST', payload())),
                          'A IA secundária respondeu.'
                        )
                      }
                      disabled={disabled}
                    >
                      {spinner('test') ?? <CheckCircle2 className="mr-2 h-4 w-4" />}
                      Testar
                    </Button>
                    <Button
                      type="button"
                      onClick={() =>
                        run('save', () => call('/api/ai/fallback', json('PUT', payload())), 'IA secundária salva.')
                      }
                      disabled={disabled}
                    >
                      {spinner('save')}
                      Salvar secundária
                    </Button>
                  </div>
                </div>
              )}
            </>
          )}
        </CardContent>
      )}
    </Card>
  );
}
