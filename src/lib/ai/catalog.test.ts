import { describe, expect, it } from 'vitest'
import { AI_CATALOG, findCatalogProvider, sameAiEndpoint } from './catalog'

const compat = (baseUrl: string) => ({ provider: 'openai_compatible' as const, baseUrl })

describe('AI catalog', () => {
  it('recognises a saved endpoint however the URL was typed', () => {
    for (const url of [
      'https://integrate.api.nvidia.com/v1',
      'https://integrate.api.nvidia.com/v1/',
      'https://integrate.api.nvidia.com/v1/chat/completions',
    ]) {
      expect(findCatalogProvider(compat(url)).id).toBe('nvidia')
    }
    expect(findCatalogProvider({ provider: 'anthropic', baseUrl: '' }).id).toBe('anthropic')
    expect(findCatalogProvider(compat('https://api.groq.com/openai/v1')).id).toBe('other')
    expect(findCatalogProvider(compat('')).id).toBe('other')
  })

  it('does not treat two different APIs as the same key', () => {
    expect(sameAiEndpoint(AI_CATALOG[0], AI_CATALOG[1])).toBe(false)
  })
})
