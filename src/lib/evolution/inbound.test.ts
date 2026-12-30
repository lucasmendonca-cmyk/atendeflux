import { describe, expect, it } from 'vitest'
import {
  buildMetaMessagesPayload,
  extractQuotedId,
  extractText,
  isIgnoredJid,
  mapStatus,
  normalizeEvent,
  resolvePhone,
  timestampSeconds,
  toMetaMessage,
} from './inbound'
import { interactiveToText } from './meta-bridge'

describe('evolution inbound translation', () => {
  it('normalizes event names', () => {
    expect(normalizeEvent('MESSAGES_UPSERT')).toBe('messages.upsert')
    expect(normalizeEvent('messages.upsert')).toBe('messages.upsert')
  })

  it('ignores groups and broadcasts', () => {
    expect(isIgnoredJid('123@g.us')).toBe(true)
    expect(isIgnoredJid('status@broadcast')).toBe(true)
    expect(isIgnoredJid('5531999998888@s.whatsapp.net')).toBe(false)
  })

  it('resolves the phone from a LID-addressed message', () => {
    expect(
      resolvePhone({ key: { remoteJid: '1234@lid', remoteJidAlt: '5531999998888@s.whatsapp.net' } }),
    ).toBe('5531999998888')
    expect(resolvePhone({ key: { remoteJid: '5531999998888@s.whatsapp.net' } })).toBe('5531999998888')
  })

  it('handles timestamps in seconds, ms and Long objects', () => {
    expect(timestampSeconds(1700000000)).toBe('1700000000')
    expect(timestampSeconds(1700000000000)).toBe('1700000000')
    expect(timestampSeconds({ low: 1700000000 })).toBe('1700000000')
  })

  it('maps a text message with reply context', () => {
    const out = toMetaMessage(
      {
        key: { id: 'ABC', remoteJid: '5531999998888@s.whatsapp.net' },
        message: { extendedTextMessage: { text: 'oi', contextInfo: { stanzaId: 'PARENT' } } },
        messageTimestamp: 1700000000,
      },
      '5531999998888',
    )
    expect(out?.message).toMatchObject({
      id: 'ABC',
      from: '5531999998888',
      type: 'text',
      text: { body: 'oi' },
      context: { id: 'PARENT' },
    })
  })

  it('maps media with mime cache info', () => {
    const out = toMetaMessage(
      {
        key: { id: 'IMG1' },
        message: { imageMessage: { mimetype: 'image/jpeg', caption: 'foto' } },
      },
      '55319',
    )
    expect(out?.message).toMatchObject({ type: 'image', image: { id: 'IMG1', mime_type: 'image/jpeg', caption: 'foto' } })
    expect(out?.media).toEqual({ id: 'IMG1', mime: 'image/jpeg' })
  })

  it('maps voice notes and strips codec params', () => {
    const out = toMetaMessage(
      { key: { id: 'AUD' }, message: { audioMessage: { mimetype: 'audio/ogg; codecs=opus' } } },
      '55',
    )
    expect(out?.message).toMatchObject({ type: 'audio', audio: { id: 'AUD', mime_type: 'audio/ogg' } })
  })

  it('maps reactions', () => {
    const out = toMetaMessage(
      { key: { id: 'R' }, message: { reactionMessage: { key: { id: 'TARGET' }, text: '👍' } } },
      '55',
    )
    expect(out?.message).toMatchObject({ type: 'reaction', reaction: { message_id: 'TARGET', emoji: '👍' } })
  })

  it('returns null for protocol messages', () => {
    expect(toMetaMessage({ key: { id: 'P' }, message: { protocolMessage: { type: 0 } } }, '55')).toBeNull()
  })

  it('extracts text and quoted id for admin commands', () => {
    const message = { extendedTextMessage: { text: '#bot', contextInfo: { stanzaId: 'ALERT1' } } }
    expect(extractText(message)).toBe('#bot')
    expect(extractQuotedId(message)).toBe('ALERT1')
    expect(extractQuotedId({ conversation: 'oi' })).toBeNull()
  })

  it('maps delivery statuses', () => {
    expect(mapStatus('DELIVERY_ACK')).toBe('delivered')
    expect(mapStatus('READ')).toBe('read')
    expect(mapStatus('SERVER_ACK')).toBe('sent')
    expect(mapStatus('PENDING')).toBeNull()
  })

  it('builds a Meta-shaped payload keyed by the instance', () => {
    const payload = buildMetaMessagesPayload({
      instance: 'crm',
      phone: '55',
      pushName: 'Ana',
      message: { id: 'X', from: '55', timestamp: '1', type: 'text', text: { body: 'oi' } },
    })
    const value = payload.entry[0].changes[0].value
    expect(value.metadata.phone_number_id).toBe('crm')
    expect(value.contacts[0]).toEqual({ profile: { name: 'Ana' }, wa_id: '55' })
  })
})

describe('interactiveToText', () => {
  it('renders buttons as a numbered menu', () => {
    expect(
      interactiveToText({
        body: { text: 'Escolha:' },
        action: { buttons: [{ reply: { id: 'a', title: 'Vendas' } }, { reply: { id: 'b', title: 'Suporte' } }] },
      }),
    ).toBe('Escolha:\n\n1. Vendas\n2. Suporte')
  })
})
