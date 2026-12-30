import { revealStoredAiKey } from '@/lib/ai/reveal-key'

/** POST /api/ai/config/key (owner only): shows the primary AI's stored key. */
export async function POST() {
  return revealStoredAiKey('primary')
}
