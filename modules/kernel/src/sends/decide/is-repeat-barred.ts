import type { RetryRule } from '../../types.ts';

export interface RepeatFacts {
  readonly retry: RetryRule;

  // whether a probe found the last attempt missing
  readonly isFoundMissing: boolean;

  // the unknown outcomes in a row, which the user's own "send it again" sets back to none
  readonly unknownStreak: number;
}

// Whether a send that waits to go again was scheduled under a rule its operation no longer has. Only
// a probe that found the send missing lets it go again under any rule.
export function isRepeatBarred(facts: RepeatFacts): boolean {
  return facts.retry.kind === 'never' && !facts.isFoundMissing && facts.unknownStreak > 0;
}
