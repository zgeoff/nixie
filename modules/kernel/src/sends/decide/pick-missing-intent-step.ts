import type { FinalOutcome } from '../../types.ts';

export type MissingIntentStep =
  | { readonly kind: 'end'; readonly outcome: FinalOutcome<unknown> }
  | { readonly kind: 'ask' };

// A send whose intent is gone can't be attempted. While it has had no effect, it ends; once an
// attempt may have happened, the owner settles it.
export function pickMissingIntentStep(
  intent: 'erased' | 'unreadable',
  hasNoEffect: boolean,
): MissingIntentStep {
  if (!hasNoEffect) {
    return { kind: 'ask' };
  }

  return intent === 'erased'
    ? { kind: 'end', outcome: { kind: 'abandoned', by: 'forget' } }
    : { kind: 'end', outcome: { kind: 'failed', reason: 'intent-unreadable' } };
}
