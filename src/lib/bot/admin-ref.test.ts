import { describe, expect, it } from 'vitest'
import { parseAdminCommand, smallestFree } from './admin-ref'

describe('smallestFree', () => {
  it('fills gaps', () => {
    expect(smallestFree([])).toBe(1)
    expect(smallestFree([1, 2, 4])).toBe(3)
    expect(smallestFree([2, 3])).toBe(1)
  })
})

describe('parseAdminCommand', () => {
  it('relay by number', () => {
    expect(parseAdminCommand('#2 Oi, já te atendo')).toEqual({ kind: 'relayRef', ref: 2, text: 'Oi, já te atendo' })
    expect(parseAdminCommand('#3')).toEqual({ kind: 'relayRef', ref: 3, text: '' })
  })
  it('commands with number or todos', () => {
    expect(parseAdminCommand('#pausar 2')).toEqual({ kind: 'cmd', cmd: '#pausar', ref: 2, all: false })
    expect(parseAdminCommand('#Pausar todos')).toEqual({ kind: 'cmd', cmd: '#pausar', ref: null, all: true })
    expect(parseAdminCommand('#bot #4')).toEqual({ kind: 'cmd', cmd: '#bot', ref: 4, all: false })
    expect(parseAdminCommand('#status')).toEqual({ kind: 'cmd', cmd: '#status', ref: null, all: false })
  })
  it('plain text', () => {
    expect(parseAdminCommand('bom dia')).toEqual({ kind: 'text' })
  })
})
