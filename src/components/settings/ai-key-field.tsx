'use client';

import { useState } from 'react';
import { toast } from 'sonner';
import { Eye, EyeOff, Loader2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Input } from '@/components/ui/input';

const MASKED_KEY = '••••••••••••••••';

/**
 * API key input with an eye button. The parent only holds what was typed
 * ('' = keep the stored key); a revealed stored key never leaves this
 * component. Remount it (change `key`) after saving or switching provider.
 */
export function AiKeyField({
  id,
  value,
  onChange,
  stored,
  canReveal,
  revealUrl,
  placeholder,
  disabled,
}: {
  id: string;
  value: string;
  onChange: (typed: string) => void;
  /** A saved key applies to the current selection. */
  stored: boolean;
  canReveal: boolean;
  revealUrl: string;
  placeholder?: string;
  disabled?: boolean;
}) {
  const t = useTranslations('Settings.aiConfig');
  const [show, setShow] = useState(false);
  const [focused, setFocused] = useState(false);
  const [revealed, setRevealed] = useState<string | null>(null);
  const [revealing, setRevealing] = useState(false);

  const usingStored = stored && !value;
  // Ao clicar no campo a máscara some, para colar uma chave nova direto.
  const shown = usingStored ? (revealed ?? (focused ? '' : MASKED_KEY)) : value;

  const toggle = async () => {
    if (show) {
      setShow(false);
      setRevealed(null);
      return;
    }
    if (!usingStored) {
      setShow(true);
      return;
    }
    setRevealing(true);
    try {
      const res = await fetch(revealUrl, { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      setRevealed(data.key);
      setShow(true);
    } catch (err) {
      toast.error((err instanceof Error && err.message) || t('showKeyFailed'));
    } finally {
      setRevealing(false);
    }
  };

  return (
    <div className="relative">
      <Input
        id={id}
        type={show ? 'text' : 'password'}
        className="pr-9"
        value={shown}
        onChange={(e) => {
          setRevealed(null);
          onChange(e.target.value);
        }}
        onFocus={() => setFocused(true)}
        onBlur={() => {
          setFocused(false);
          // Não digitou nada: volta para a chave salva, escondida.
          if (usingStored && !revealed) setShow(false);
        }}
        placeholder={placeholder}
        disabled={disabled}
        autoComplete="off"
      />
      {(!usingStored || canReveal) && (
        <button
          type="button"
          onClick={toggle}
          disabled={revealing}
          aria-label={show ? t('hideKey') : t('showKey')}
          className="text-muted-foreground hover:text-foreground absolute top-1/2 right-2 -translate-y-1/2"
        >
          {revealing ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : show ? (
            <EyeOff className="h-4 w-4" />
          ) : (
            <Eye className="h-4 w-4" />
          )}
        </button>
      )}
    </div>
  );
}
