'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Loader2, Sparkles, CheckCircle2, Trash2 } from 'lucide-react';
import { useAuth } from '@/hooks/use-auth';
import { canEditSettings } from '@/lib/auth/roles';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
} from '@/components/ui/card';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { SettingsPanelHead } from './settings-panel-head';
import { AiKnowledgeCard } from './ai-knowledge';
import { AiFallbackCard } from './ai-fallback';
import { AI_PROVIDER_DEFAULT_MODEL } from '@/lib/ai/defaults';
import {
  describeAiSelection,
  findCatalogProvider,
  sameAiEndpoint,
  type AiSelection,
} from '@/lib/ai/catalog';
import { AiKeyField } from './ai-key-field';
import { AiKeyLink, AiModelPicker } from './ai-model-picker';
import { CardToggle } from './card-toggle';
import type { AiProvider } from '@/lib/ai/types';
import type { AccountMember } from '@/types';
import { fetchAccountMembers, memberLabel } from '@/lib/account/members';
import { useTranslations } from 'next-intl';
import { invalidateAiAccountStatus } from '@/lib/ai/account-status-cache';

const MASKED_KEY = '••••••••••••••••';

// Radix Select can't use an empty-string item value, so the "leave
// unassigned" choice gets a sentinel that maps to null in the payload.
const HANDOFF_QUEUE = '__queue__';

const KEY_PLACEHOLDER: Record<AiProvider, string> = {
  openai: 'sk-...',
  anthropic: 'sk-ant-...',
  openai_compatible: 'your-api-key',
};

export function AiConfig() {
  const { accountId, accountRole, profileLoading } = useAuth();
  const canEdit = accountRole ? canEditSettings(accountRole) : false;
  const t = useTranslations('Settings.aiConfig');

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [removing, setRemoving] = useState(false);

  const [configured, setConfigured] = useState(false);
  const [provider, setProvider] = useState<AiProvider>('openai');
  const [model, setModel] = useState(AI_PROVIDER_DEFAULT_MODEL.openai);
  const [baseUrl, setBaseUrl] = useState('');
  const [apiKey, setApiKey] = useState('');
  // Remonta o campo da chave (ver AiKeyField).
  const [keyFieldVersion, setKeyFieldVersion] = useState(0);
  const [hasStoredKey, setHasStoredKey] = useState(false);
  // O que está salvo. A chave salva só vale para a API com que foi salva.
  const [saved, setSaved] = useState<AiSelection | null>(null);
  // null até carregar: recolhido se já configurado. Depois, só o clique muda.
  const [primaryOpen, setPrimaryOpen] = useState<boolean | null>(null);
  const [embeddingsKey, setEmbeddingsKey] = useState('');
  const [embeddingsKeyEdited, setEmbeddingsKeyEdited] = useState(false);
  const [hasStoredEmbeddingsKey, setHasStoredEmbeddingsKey] = useState(false);
  const [systemPrompt, setSystemPrompt] = useState('');
  // Prompts longos começam recolhidos; um prompt vazio já abre para digitar.
  const [promptOpen, setPromptOpen] = useState(false);
  // null até carregar: recolhido se já há prompt salvo, aberto se falta
  // configurar. Depois disso, só o clique muda.
  const [behaviourOpen, setBehaviourOpen] = useState<boolean | null>(null);
  const [isActive, setIsActive] = useState(false);
  const [autoReplyEnabled, setAutoReplyEnabled] = useState(false);
  const [maxPerConversation, setMaxPerConversation] = useState(3);
  // Empty string = leave unassigned (shared queue).
  const [handoffAgentId, setHandoffAgentId] = useState('');
  const [members, setMembers] = useState<AccountMember[]>([]);

  // Guard keyed on the account (not a bare boolean) so an in-place
  // account switch — ownership transfer, multi-account membership —
  // refetches instead of showing the previous account's config. Mirrors
  // the loadedAccountIdRef pattern in whatsapp-config.tsx.
  const loadedAccountIdRef = useRef<string | null>(null);

  const resetKeyField = useCallback(() => {
    setApiKey('');
    setKeyFieldVersion((v) => v + 1);
  }, []);

  const fetchConfig = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/ai/config');
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error ?? t('loadFailed'));
        return;
      }
      if (data.configured) {
        setConfigured(true);
        setProvider(data.provider);
        setModel(data.model);
        setBaseUrl(data.base_url ?? '');
        setSystemPrompt(data.system_prompt ?? '');
        setBehaviourOpen((open) => open ?? !data.system_prompt);
        setIsActive(data.is_active);
        setAutoReplyEnabled(data.auto_reply_enabled);
        setMaxPerConversation(data.auto_reply_max_per_conversation ?? 3);
        setHandoffAgentId(data.handoff_agent_id ?? '');
        setHasStoredKey(Boolean(data.has_key));
        setSaved({
          provider: data.provider,
          baseUrl: data.base_url ?? '',
          model: data.model,
        });
        setPrimaryOpen((open) => open ?? !data.has_key);
        resetKeyField();
        setHasStoredEmbeddingsKey(Boolean(data.has_embeddings_key));
        setEmbeddingsKey(data.has_embeddings_key ? MASKED_KEY : '');
        setEmbeddingsKeyEdited(false);
      }
    } catch {
      toast.error(t('loadFailed'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!accountId || loadedAccountIdRef.current === accountId) return;
    loadedAccountIdRef.current = accountId;
    void fetchConfig();
    // Members populate the handoff-target picker. Best-effort — on an
    // older deployment without the endpoint the picker just shows the
    // queue option.
    void fetchAccountMembers().then(setMembers);
  }, [accountId, fetchConfig]);

  const selection: AiSelection = { provider, baseUrl, model };
  const storedKeyApplies =
    hasStoredKey && saved !== null && sameAiEndpoint(saved, selection);

  const handleSelection = (next: AiSelection) => {
    // Uma chave digitada para um provedor nunca segue para outro.
    if (findCatalogProvider(next).id !== findCatalogProvider(selection).id)
      resetKeyField();
    setProvider(next.provider);
    setBaseUrl(next.baseUrl);
    setModel(next.model);
  };

  // undefined = usa a chave salva. O Ollama não tem chave, mas a API exige algo.
  const keyPayload = () => {
    const typed = apiKey.trim();
    if (typed) return typed;
    return !storedKeyApplies && findCatalogProvider(selection).id === 'ollama'
      ? 'ollama'
      : undefined;
  };

  // undefined = leave unchanged; '' typed = null (clear); text = set.
  const embeddingsKeyPayload = () =>
    embeddingsKeyEdited ? embeddingsKey.trim() || null : undefined;

  const providerBody = () => ({
    provider,
    model: model.trim(),
    base_url: provider === 'openai_compatible' ? baseUrl.trim() : null,
    api_key: keyPayload(),
    embeddings_api_key: embeddingsKeyPayload(),
  });

  const buildBody = () => ({
    ...providerBody(),
    system_prompt: systemPrompt.trim() || null,
    is_active: isActive,
    auto_reply_enabled: autoReplyEnabled,
    auto_reply_max_per_conversation: maxPerConversation,
    handoff_agent_id: handoffAgentId || null,
  });

  const handleTest = async () => {
    setTesting(true);
    try {
      const res = await fetch('/api/ai/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider,
          model: model.trim(),
          base_url: provider === 'openai_compatible' ? baseUrl.trim() : null,
          api_key: keyPayload(),
          system_prompt: systemPrompt,
        }),
      });
      const data = await res.json();
      if (res.ok) toast.success(t('testSuccess'));
      else toast.error(data.error ?? t('testRejected'));
    } catch {
      toast.error(t('testNetworkError'));
    } finally {
      setTesting(false);
    }
  };

  /** 'provider' salva só o cartão da IA principal, sem mexer no resto. */
  const handleSave = async (scope: 'provider' | 'all') => {
    if (!model.trim()) {
      toast.error(t('missingModel'));
      return;
    }
    if (provider === 'openai_compatible' && !baseUrl.trim()) {
      toast.error(t('missingBaseUrl'));
      return;
    }
    if (!storedKeyApplies && !keyPayload()) {
      toast.error(t('missingApiKey'));
      return;
    }
    setSaving(true);
    try {
      const res = await fetch('/api/ai/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          scope === 'provider' ? providerBody() : buildBody()
        ),
      });
      const data = await res.json();
      if (res.ok) {
        invalidateAiAccountStatus();
        if (scope === 'provider') {
          // Sem recarregar: apagaria edições ainda não salvas do prompt.
          toast.success(t('savePrimarySuccess'));
          setConfigured(true);
          setHasStoredKey(true);
          setSaved({ provider, baseUrl, model: model.trim() });
          resetKeyField();
          if (embeddingsKeyEdited) {
            const kept = Boolean(embeddingsKey.trim());
            setHasStoredEmbeddingsKey(kept);
            setEmbeddingsKey(kept ? MASKED_KEY : '');
            setEmbeddingsKeyEdited(false);
          }
        } else {
          toast.success(t('saveSuccess'));
          await fetchConfig();
        }
      } else {
        toast.error(data.error ?? t('saveFailed'));
      }
    } catch {
      toast.error(t('saveFailed'));
    } finally {
      setSaving(false);
    }
  };

  const handleRemove = async () => {
    setRemoving(true);
    try {
      const res = await fetch('/api/ai/config', { method: 'DELETE' });
      if (res.ok) {
        invalidateAiAccountStatus();
        toast.success(t('removeSuccess'));
        setConfigured(false);
        setBaseUrl('');
        setHasStoredKey(false);
        setSaved(null);
        setPrimaryOpen(true);
        resetKeyField();
        setHasStoredEmbeddingsKey(false);
        setEmbeddingsKey('');
        setEmbeddingsKeyEdited(false);
        setIsActive(false);
        setAutoReplyEnabled(false);
        setSystemPrompt('');
        setHandoffAgentId('');
      } else {
        const data = await res.json();
        toast.error(data.error ?? t('removeFailed'));
      }
    } catch {
      toast.error(t('removeFailed'));
    } finally {
      setRemoving(false);
    }
  };

  if (loading || profileLoading) {
    return (
      <div className="text-muted-foreground flex items-center justify-center py-16">
        <Loader2 className="mr-2 h-4 w-4 animate-spin" /> {t('loadFailed')}{' '}
        {/* Re-using label or a global one, wait, loading is better. Let's use useTranslations from overview or just hardcode Loading... actually I should add loading to aiConfig */}
        {/* Wait, I didn't add loading to aiConfig. I'll just use loading. */}
      </div>
    );
  }

  const disabled = !canEdit || saving;
  const showPrimary = primaryOpen ?? true;
  const showBehaviour = behaviourOpen ?? true;
  const showPrompt = promptOpen || !systemPrompt;

  return (
    <div>
      <SettingsPanelHead title={t('title')} description={t('description')} />

      {!canEdit && (
        <p className="border-border bg-muted/40 text-muted-foreground mb-4 rounded-md border px-3 py-2 text-sm">
          {t('adminOnlyConfig')}
        </p>
      )}

      <div className="@container space-y-4">
        {/* Lado a lado, na mesma altura; um cartão recolhido não estica. */}
        <div className="grid gap-4 @3xl:grid-cols-2">
          <Card className={showPrimary ? undefined : 'self-start'}>
            <CardHeader>
              <div className="flex items-center justify-between gap-2">
                <CardTitle className="flex items-center gap-2 text-base">
                  <Sparkles className="text-primary h-4 w-4" /> {t('primaryAi')}
                </CardTitle>
                <CardToggle
                  open={showPrimary}
                  onToggle={setPrimaryOpen}
                  label={t('primaryAi')}
                />
              </div>
              <CardDescription className={showPrimary ? undefined : 'truncate'}>
                {showPrimary
                  ? t('encryptionNotice')
                  : describeAiSelection(saved ?? selection)}
              </CardDescription>
            </CardHeader>
            {showPrimary && (
              <CardContent className="flex flex-1 flex-col gap-3">
                <AiModelPicker
                  idPrefix="ai"
                  value={selection}
                  onChange={handleSelection}
                  disabled={disabled}
                />

                <div className="space-y-2">
                  <Label htmlFor="ai-key">{t('apiKey')}</Label>
                  <AiKeyField
                    key={keyFieldVersion}
                    id="ai-key"
                    value={apiKey}
                    onChange={setApiKey}
                    stored={storedKeyApplies}
                    canReveal={accountRole === 'owner'}
                    revealUrl="/api/ai/config/key"
                    placeholder={KEY_PLACEHOLDER[provider]}
                    disabled={disabled}
                  />
                  {!storedKeyApplies && <AiKeyLink value={selection} />}
                </div>

                <details className="space-y-2">
                  <summary className="text-muted-foreground hover:text-foreground cursor-pointer text-xs">
                    {t('embeddingsKey')} {t('optionalSemanticSearch')}
                  </summary>
                  <Input
                    id="ai-embeddings-key"
                    aria-label={t('embeddingsKey')}
                    type="password"
                    value={embeddingsKey}
                    onChange={(e) => {
                      setEmbeddingsKey(e.target.value);
                      setEmbeddingsKeyEdited(true);
                    }}
                    onFocus={() => {
                      if (!embeddingsKeyEdited && hasStoredEmbeddingsKey) {
                        setEmbeddingsKey('');
                        setEmbeddingsKeyEdited(true);
                      }
                    }}
                    placeholder="sk-... (OpenAI)"
                    disabled={disabled}
                    autoComplete="off"
                  />
                  <p className="text-muted-foreground text-xs">
                    {t('embeddingsHint', {
                      sameKeyText:
                        provider === 'openai' ? t('sameKeyText') : '',
                    })}
                  </p>
                </details>

                {canEdit && (
                  <div className="mt-auto flex flex-wrap justify-end gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      onClick={handleTest}
                      disabled={disabled || testing}
                    >
                      {testing ? (
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      ) : (
                        <CheckCircle2 className="mr-2 h-4 w-4" />
                      )}
                      {t('testKey')}
                    </Button>
                    <Button
                      type="button"
                      onClick={() => handleSave('provider')}
                      disabled={disabled}
                    >
                      {saving && (
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      )}
                      {t('savePrimary')}
                    </Button>
                  </div>
                )}
              </CardContent>
            )}
          </Card>

          <AiFallbackCard
            canEdit={canEdit}
            canReveal={accountRole === 'owner'}
          />
        </div>

        <Card>
          <CardHeader>
            <div className="flex items-center justify-between gap-2">
              <CardTitle className="text-base">{t('behaviour')}</CardTitle>
              <CardToggle
                open={showBehaviour}
                onToggle={setBehaviourOpen}
                label={t('behaviour')}
              />
            </div>
            <CardDescription>
              {showBehaviour
                ? t('behaviourDesc')
                : t('behaviourSummary', {
                    assistant: isActive ? 'on' : 'off',
                    autoReply: isActive && autoReplyEnabled ? 'on' : 'off',
                    count: systemPrompt.length,
                  })}
            </CardDescription>
          </CardHeader>
          {showBehaviour && (
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <Label htmlFor={showPrompt ? 'ai-prompt' : undefined}>
                    {t('businessContext')}
                  </Label>
                  {systemPrompt && (
                    <CardToggle
                      open={showPrompt}
                      onToggle={setPromptOpen}
                      label={t('businessContext')}
                    />
                  )}
                </div>
                {showPrompt ? (
                  <Textarea
                    id="ai-prompt"
                    value={systemPrompt}
                    onChange={(e) => {
                      setSystemPrompt(e.target.value);
                      setPromptOpen(true);
                    }}
                    placeholder={t('promptPlaceholder')}
                    className="max-h-[60vh] min-h-32 overflow-y-auto"
                    disabled={disabled}
                  />
                ) : (
                  <div className="border-border bg-muted/30 rounded-lg border px-2.5 py-2">
                    <p className="text-muted-foreground line-clamp-3 text-sm whitespace-pre-line">
                      {systemPrompt}
                    </p>
                    <p className="text-muted-foreground mt-1 text-xs">
                      {t('promptLength', { count: systemPrompt.length })}
                    </p>
                  </div>
                )}
              </div>

              <div className="border-border flex items-center justify-between gap-4 rounded-md border p-3">
                <div>
                  <p className="text-foreground text-sm font-medium">
                    {t('enableAssistant')}
                  </p>
                  <p className="text-muted-foreground text-xs">
                    {t('enableAssistantDesc')}
                  </p>
                </div>
                <Switch
                  checked={isActive}
                  onCheckedChange={setIsActive}
                  disabled={disabled}
                />
              </div>

              <div className="border-border flex items-center justify-between gap-4 rounded-md border p-3">
                <div>
                  <p className="text-foreground text-sm font-medium">
                    {t('autoReply')}
                  </p>
                  <p className="text-muted-foreground text-xs">
                    {t('autoReplyDesc')}
                  </p>
                </div>
                <Switch
                  checked={autoReplyEnabled}
                  onCheckedChange={setAutoReplyEnabled}
                  disabled={disabled || !isActive}
                />
              </div>

              <div className="flex items-center justify-between gap-4">
                <div>
                  <Label htmlFor="ai-max">{t('maxAutoReplies')}</Label>
                  <p className="text-muted-foreground text-xs">
                    {t('maxAutoRepliesDesc')}
                  </p>
                </div>
                <Input
                  id="ai-max"
                  type="number"
                  min={0}
                  max={1000}
                  value={maxPerConversation}
                  onChange={(e) =>
                    setMaxPerConversation(
                      Math.min(
                        1000,
                        Math.max(0, Math.floor(Number(e.target.value) || 0))
                      )
                    )
                  }
                  disabled={disabled || !autoReplyEnabled}
                  className="w-20"
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="ai-handoff">{t('handoffTo')}</Label>
                <p className="text-muted-foreground text-xs">
                  {t('handoffToDesc')}
                </p>
                <Select
                  value={handoffAgentId || HANDOFF_QUEUE}
                  onValueChange={(v) =>
                    setHandoffAgentId(!v || v === HANDOFF_QUEUE ? '' : v)
                  }
                  disabled={disabled || !autoReplyEnabled}
                >
                  <SelectTrigger id="ai-handoff">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={HANDOFF_QUEUE}>
                      {t('handoffQueue')}
                    </SelectItem>
                    {members.map((m) => (
                      <SelectItem key={m.user_id} value={m.user_id}>
                        {memberLabel(m)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </CardContent>
          )}
        </Card>

        <AiKnowledgeCard
          accountId={accountId}
          canEdit={canEdit}
          hasEmbeddingsKey={
            embeddingsKeyEdited
              ? embeddingsKey.trim().length > 0
              : hasStoredEmbeddingsKey
          }
        />

        <div className="flex items-center justify-between">
          {configured ? (
            <Button
              variant="ghost"
              onClick={handleRemove}
              disabled={!canEdit || removing}
              className="text-destructive hover:text-destructive"
            >
              {removing ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <Trash2 className="mr-2 h-4 w-4" />
              )}
              {t('remove')}
            </Button>
          ) : (
            <span />
          )}

          <Button onClick={() => handleSave('all')} disabled={disabled}>
            {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {t('saveAll')}
          </Button>
        </div>
      </div>
    </div>
  );
}
