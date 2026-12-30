import { revealStoredAiKey } from '@/lib/ai/reveal-key'

/** POST /api/ai/fallback/key (owner only): shows the secondary AI's stored key. */
export async function POST() {
  return revealStoredAiKey('fallback')
}
