/**
 * Cron tick for the bot: re-alerts the admin number for conversations
 * still waiting on a human (every `reminder_interval_minutes`, up to
 * `reminder_max` times). Call every minute with header
 * `x-cron-secret: $AUTOMATION_CRON_SECRET` (the docker-compose `cron`
 * service does this).
 */
import { timingSafeEqual } from 'node:crypto'
import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/ai/admin-client'
import { runHandoffReminders } from '@/lib/bot/handoff'
import { runDueReminders } from '@/lib/bot/reminders'
import { runLateResponses } from '@/lib/response-time/late'

export async function GET(request: Request) {
  const expected = process.env.AUTOMATION_CRON_SECRET
  if (!expected) return NextResponse.json({ error: 'cron not configured' }, { status: 503 })
  const supplied = Buffer.from(request.headers.get('x-cron-secret') ?? '')
  const want = Buffer.from(expected)
  if (supplied.length !== want.length || !timingSafeEqual(supplied, want)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  const db = supabaseAdmin()
  const reminders = await runHandoffReminders(db)
  const cardReminders = await runDueReminders(db)
  const lateResponses = await runLateResponses(db)
  return NextResponse.json({ reminders, cardReminders, lateResponses })
}
