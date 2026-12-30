/**
 * Connect / inspect / disconnect the WhatsApp number on the Evolution
 * API (QR code). Admin only.
 *
 *   GET    → { enabled, state, phone, qr, pairingCode }
 *   POST   → create the instance if needed, point its webhook at the CRM,
 *            upsert whatsapp_config and return the QR code to scan.
 *   DELETE → log the phone out of the instance.
 */
import crypto from 'node:crypto'
import { NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { encrypt } from '@/lib/whatsapp/encryption'
import {
  evoConnectionState,
  evoEnsureInstance,
  evoLogout,
  evoOwnNumber,
  evoQrCode,
  evolutionEnv,
  isEvolutionMode,
} from '@/lib/evolution/client'

function admin() {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)
}

function webhookUrl(): string {
  const base = (process.env.EVOLUTION_WEBHOOK_URL ?? 'http://wacrm:3000/api/evolution/webhook').trim()
  const token = (process.env.EVOLUTION_WEBHOOK_TOKEN ?? '').trim()
  if (!token) throw new Error('Defina EVOLUTION_WEBHOOK_TOKEN no .env')
  const url = new URL(base)
  url.searchParams.set('token', token)
  return url.toString()
}

function disabled() {
  return NextResponse.json({ enabled: false })
}

export async function GET() {
  try {
    await requireRole('admin')
    if (!isEvolutionMode()) return disabled()
    const state = await evoConnectionState()
    let qr: string | null = null
    let pairingCode: string | null = null
    if (state === 'connecting' || state === 'close') {
      const r = await evoQrCode().catch(() => null)
      qr = r?.qr ?? null
      pairingCode = r?.pairingCode ?? null
    }
    const phone = state === 'open' ? await evoOwnNumber() : null
    return NextResponse.json({ enabled: true, instance: evolutionEnv().instance, state, phone, qr, pairingCode })
  } catch (err) {
    return toErrorResponse(err)
  }
}

export async function POST() {
  try {
    const { accountId, userId } = await requireRole('admin')
    if (!isEvolutionMode()) return disabled()
    const { instance } = evolutionEnv()

    await evoEnsureInstance(webhookUrl())

    const db = admin()
    const { data: existing } = await db
      .from('whatsapp_config')
      .select('id')
      .eq('account_id', accountId)
      .maybeSingle()
    const row = {
      phone_number_id: instance,
      waba_id: null,
      // Not used in Evolution mode; columns are NOT NULL.
      access_token: encrypt('evolution'),
      verify_token: encrypt(crypto.randomBytes(16).toString('hex')),
      updated_at: new Date().toISOString(),
    }
    const { error } = existing
      ? await db.from('whatsapp_config').update(row).eq('id', existing.id)
      : await db.from('whatsapp_config').insert({ ...row, account_id: accountId, user_id: userId, status: 'disconnected' })
    if (error) {
      console.error('[evolution/setup] whatsapp_config save failed:', error)
      return NextResponse.json({ error: `Falha ao salvar a configuração: ${error.message}` }, { status: 500 })
    }

    const state = await evoConnectionState()
    if (state === 'open') {
      await db
        .from('whatsapp_config')
        .update({ status: 'connected', connected_at: new Date().toISOString(), registered_at: new Date().toISOString() })
        .eq('account_id', accountId)
      return NextResponse.json({ enabled: true, instance, state, phone: await evoOwnNumber(), qr: null, pairingCode: null })
    }
    const { qr, pairingCode } = await evoQrCode()
    return NextResponse.json({ enabled: true, instance, state, phone: null, qr, pairingCode })
  } catch (err) {
    if (err instanceof Error && !('status' in err)) {
      console.error('[evolution/setup] failed:', err.message)
      return NextResponse.json({ error: err.message }, { status: 502 })
    }
    return toErrorResponse(err)
  }
}

export async function DELETE() {
  try {
    const { accountId } = await requireRole('admin')
    if (!isEvolutionMode()) return disabled()
    await evoLogout().catch(() => {})
    await admin().from('whatsapp_config').update({ status: 'disconnected' }).eq('account_id', accountId)
    return NextResponse.json({ ok: true })
  } catch (err) {
    return toErrorResponse(err)
  }
}
