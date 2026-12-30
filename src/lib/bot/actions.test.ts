import { describe, expect, it } from 'vitest'
import { botActionsPrompt, parseBotActions } from './actions'
import { fillTemplate } from './settings'

describe('parseBotActions', () => {
  it('strips control lines and returns actions', () => {
    const { text, actions } = parseBotActions('Perfeito, já te mando o orçamento!\n[[ETAPA: Proposta]]\n[[TAG: quente]]')
    expect(text).toBe('Perfeito, já te mando o orçamento!')
    expect(actions).toEqual([
      { kind: 'stage', value: 'Proposta' },
      { kind: 'tag', value: 'quente' },
    ])
  })

  it('is case-insensitive and keeps text without actions intact', () => {
    expect(parseBotActions('[[etapa:Fechado]]').actions).toEqual([{ kind: 'stage', value: 'Fechado' }])
    expect(parseBotActions('Olá!')).toEqual({ text: 'Olá!', actions: [] })
  })
})

describe('botActionsPrompt', () => {
  it('lists the allowed stages and tags', () => {
    const p = botActionsPrompt([{ id: '1', name: 'Novo', pipelineId: 'p' }], ['vip'])
    expect(p).toContain('"Novo"')
    expect(p).toContain('"vip"')
    expect(botActionsPrompt([], [])).toBeNull()
  })
})

describe('fillTemplate', () => {
  it('replaces known placeholders only', () => {
    expect(fillTemplate('{nome} quer humano {x}', { nome: 'Ana' })).toBe('Ana quer humano {x}')
  })
})
