import type { RetryRule } from '../../types.ts';
import type { UnknownReason } from '../types.ts';

export interface ClaimBarFacts {
  readonly retry: RetryRule;

  // an earlier attempt was neither refused nor proven missing
  readonly mayHaveGone: boolean;

  // the user chose "Send it again" since the latest attempt
  readonly isOwnerRetry: boolean;

  // the user answered what the latest attempt asked midway
  readonly isAnswered: boolean;
  readonly isRestored: boolean;
  readonly keyFirstAttemptAtMs: number | null;
  readonly nowMs: number;
}

// Why a send that waits to go again may not, or null when it may. Checked as the attempt starts, so a
// repeat that a question, downtime or the schedule pushed past its key's window, or whose operation
// has a narrower rule now, never goes.
export function pickClaimBar(facts: ClaimBarFacts): UnknownReason | null {
  if (
    !facts.mayHaveGone ||
    facts.isOwnerRetry ||
    facts.isAnswered ||
    facts.retry.kind === 'repeatable'
  ) {
    return null;
  }

  if (facts.retry.kind === 'never') {
    return 'no-retry';
  }

  if (facts.isRestored) {
    return 'restored';
  }

  return facts.nowMs - (facts.keyFirstAttemptAtMs ?? facts.nowMs) >= facts.retry.windowMs
    ? 'key-expired'
    : null;
}
