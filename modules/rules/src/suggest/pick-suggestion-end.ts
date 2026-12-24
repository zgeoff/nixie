import type { ActionState } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import type { SuggestionEnd } from './types.ts';

// How a suggestion ended, by what became of its card, or null while the card waits.
export function pickSuggestionEnd(state: ActionState): SuggestionEnd | null {
  return match(state)
    .returnType<SuggestionEnd | null>()
    .with('asked', 'preparing', 'sending', 'sent', () => null)
    .with('done', () => 'approved')
    .with('rejected', () => 'rejected')
    .with('expired', () => 'expired')
    .with('withdrawn', 'refused', 'denied', 'failed', 'revoked', () => 'withdrawn')
    .exhaustive();
}
