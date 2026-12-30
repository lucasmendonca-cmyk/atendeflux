'use client';

import { useState } from 'react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { AI_CATALOG, findCatalogProvider, type AiCatalogProvider, type AiSelection } from '@/lib/ai/catalog';

const OTHER_MODEL = '__other__';

/**
 * Provider + model menus with plain names. The model id is only typed
 * when someone picks "Outro modelo"; the URL only shows for providers
 * whose address can vary.
 */
export function AiModelPicker({
  idPrefix,
  value,
  onChange,
  exclude = [],
  disabled,
}: {
  idPrefix: string;
  value: AiSelection;
  onChange: (next: AiSelection) => void;
  exclude?: AiCatalogProvider['id'][];
  disabled?: boolean;
}) {
  const [typing, setTyping] = useState(false);
  const current = findCatalogProvider(value);
  const known = current.models.some((m) => m.id === value.model);
  const custom = typing || !known;

  const pickProvider = (id: string) => {
    const next = AI_CATALOG.find((p) => p.id === id);
    if (!next || next.id === current.id) return;
    setTyping(false);
    onChange({ provider: next.provider, baseUrl: next.baseUrl, model: next.models[0]?.id ?? '' });
  };

  const pickModel = (id: string) => {
    setTyping(id === OTHER_MODEL);
    onChange({ ...value, model: id === OTHER_MODEL ? '' : id });
  };

  return (
    <div className="@container">
      <div className="grid gap-3 @md:grid-cols-2">
        <div className="min-w-0 space-y-2">
          <Label htmlFor={`${idPrefix}-provider`}>Provedor</Label>
          <Select value={current.id} onValueChange={(v) => pickProvider(String(v))} disabled={disabled}>
            <SelectTrigger id={`${idPrefix}-provider`} className="w-full min-w-0">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {AI_CATALOG.filter((p) => !exclude.includes(p.id)).map((p) => (
                <SelectItem key={p.id} value={p.id}>
                  {p.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="min-w-0 space-y-2">
          <Label htmlFor={current.models.length > 0 ? `${idPrefix}-model` : `${idPrefix}-model-id`}>Modelo</Label>
          {current.models.length > 0 && (
            <Select
              value={custom ? OTHER_MODEL : value.model}
              onValueChange={(v) => pickModel(String(v))}
              disabled={disabled}
            >
              <SelectTrigger id={`${idPrefix}-model`} className="w-full min-w-0">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {current.models.map((m) => (
                  <SelectItem key={m.id} value={m.id}>
                    {m.label}
                  </SelectItem>
                ))}
                <SelectItem value={OTHER_MODEL}>Outro modelo (digitar)</SelectItem>
              </SelectContent>
            </Select>
          )}
          {custom && (
            <Input
              id={`${idPrefix}-model-id`}
              aria-label="Nome técnico do modelo"
              placeholder="Nome técnico do modelo"
              value={value.model}
              onChange={(e) => onChange({ ...value, model: e.target.value })}
              disabled={disabled}
              autoComplete="off"
            />
          )}
        </div>

        {(current.id === 'other' || current.id === 'ollama') && (
          <div className="space-y-2 @md:col-span-2">
            <Label htmlFor={`${idPrefix}-url`}>Endereço da API (URL base)</Label>
            <Input
              id={`${idPrefix}-url`}
              placeholder="https://api.exemplo.com/v1"
              value={value.baseUrl}
              onChange={(e) => onChange({ ...value, baseUrl: e.target.value })}
              disabled={disabled}
              autoComplete="off"
            />
          </div>
        )}
      </div>
    </div>
  );
}

/** "Não tem chave?" com o link do provedor escolhido. */
export function AiKeyLink({ value }: { value: AiSelection }) {
  const { keyUrl, label } = findCatalogProvider(value);
  if (!keyUrl) return null;
  return (
    <p className="text-muted-foreground text-xs">
      Não tem chave?{' '}
      <a href={keyUrl} target="_blank" rel="noreferrer" className="text-primary underline">
        Gere uma em {label}
      </a>
    </p>
  );
}
