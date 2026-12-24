import { match } from 'ts-pattern';
import { PRIVATE_REASON } from './constants.ts';
import type { SettledResult } from './write-settled.ts';

// A private end without its words, or null for a result that isn't one.
export function pickMaskedEnd(result: SettledResult): SettledResult | null {
  return match(result)
    .returnType<SettledResult | null>()
    .with({ kind: 'failed', isPrivate: true }, (failed) => ({ ...failed, reason: PRIVATE_REASON }))
    .with({ kind: 'sent', isPrivate: true, outcome: { kind: 'failed' } }, (sent) => ({
      ...sent,
      outcome: { ...sent.outcome, reason: PRIVATE_REASON },
    }))
    .with({ kind: 'refused', isPrivate: true }, (refused) => ({
      kind: 'refused',
      actionID: refused.actionID,
      refusal: null,
      isPrivate: true,
    }))
    .otherwise(() => null);
}
