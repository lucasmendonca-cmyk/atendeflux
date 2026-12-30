import type { AiProvider } from './types'

/**
 * Provedores e modelos do menu nas telas de IA. A lista é curada de
 * propósito: o catálogo da NVIDIA (/v1/models) inclui modelos que
 * respondem 404 para muitas contas. Quem precisa de outro digita o id em
 * "Outro modelo". O primeiro modelo de cada provedor é o recomendado.
 */
export interface AiCatalogProvider {
  id: 'nvidia' | 'gemini' | 'openai' | 'anthropic' | 'ollama' | 'other'
  label: string
  provider: AiProvider
  /** Só para provedores compatíveis com OpenAI. */
  baseUrl: string
  models: { id: string; label: string }[]
  /** Onde gerar a chave. */
  keyUrl?: string
}

export const AI_CATALOG: AiCatalogProvider[] = [
  {
    id: 'nvidia',
    label: 'NVIDIA',
    provider: 'openai_compatible',
    baseUrl: 'https://integrate.api.nvidia.com/v1',
    models: [
      { id: 'nvidia/nemotron-3.5-lightning-30b-a3b', label: 'Nemotron Lightning: rápido, bom para atendimento' },
      { id: 'nvidia/nemotron-3-ultra-550b-a55b', label: 'Nemotron Ultra: mais capaz, mais lento' },
      { id: 'openai/gpt-oss-20b', label: 'GPT-OSS 20B: alternativa leve' },
    ],
    keyUrl: 'https://build.nvidia.com/nvidia/nemotron-3.5-lightning-30b-a3b',
  },
  {
    id: 'gemini',
    label: 'Google Gemini',
    provider: 'openai_compatible',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    models: [
      { id: 'gemini-3.5-flash-lite', label: 'Gemini Flash-Lite: rápido e econômico' },
      { id: 'gemini-3.8-flash', label: 'Gemini Flash: mais capaz' },
    ],
    keyUrl: 'https://aistudio.google.com/apikey',
  },
  {
    id: 'openai',
    label: 'OpenAI (ChatGPT)',
    provider: 'openai',
    baseUrl: '',
    models: [
      { id: 'gpt-5.4-mini', label: 'GPT-5.4 mini: equilibrado' },
      { id: 'gpt-5.4-nano', label: 'GPT-5.4 nano: mais barato' },
    ],
    keyUrl: 'https://platform.openai.com/api-keys',
  },
  {
    id: 'anthropic',
    label: 'Anthropic (Claude)',
    provider: 'anthropic',
    baseUrl: '',
    models: [
      { id: 'claude-haiku-5-5', label: 'Claude Haiku: rápido e econômico' },
      { id: 'claude-sonnet-5-6', label: 'Claude Sonnet: mais capaz' },
    ],
    keyUrl: 'https://platform.claude.com/settings/keys',
  },
  {
    id: 'ollama',
    label: 'Ollama (no seu computador)',
    provider: 'openai_compatible',
    baseUrl: 'http://host.docker.internal:11434/v1',
    models: [{ id: 'nemotron-3-nano:4b', label: 'Nemotron Nano 4B (precisa estar instalado)' }],
  },
  {
    id: 'other',
    label: 'Outro (compatível com OpenAI)',
    provider: 'openai_compatible',
    baseUrl: '',
    models: [],
  },
]

export interface AiSelection {
  provider: AiProvider
  baseUrl: string
  model: string
}

function normalizeUrl(url: string): string {
  return url.trim().replace(/\/+$/, '').replace(/\/chat\/completions$/, '').toLowerCase()
}

/** Mesma API: uma chave salva vale para as duas seleções. */
export function sameAiEndpoint(
  a: Pick<AiSelection, 'provider' | 'baseUrl'>,
  b: Pick<AiSelection, 'provider' | 'baseUrl'>,
): boolean {
  if (a.provider !== b.provider) return false
  return a.provider !== 'openai_compatible' || normalizeUrl(a.baseUrl) === normalizeUrl(b.baseUrl)
}

/** Entrada do menu que corresponde ao que está salvo; "Outro" se nenhuma. */
export function findCatalogProvider(
  sel: Pick<AiSelection, 'provider' | 'baseUrl'>,
): AiCatalogProvider {
  return (
    AI_CATALOG.find((p) => p.id !== 'other' && sameAiEndpoint(p, sel)) ??
    AI_CATALOG[AI_CATALOG.length - 1]
  )
}

/** "NVIDIA · Nemotron Lightning", for a collapsed card. */
export function describeAiSelection(value: AiSelection): string {
  const provider = findCatalogProvider(value)
  const model = provider.models.find((m) => m.id === value.model)?.label ?? value.model
  return [provider.label, model].filter(Boolean).join(' · ')
}
