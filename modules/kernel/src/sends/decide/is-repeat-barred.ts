import type { RetryRule } from '../../types.ts';

export interface RepeatFacts {
  readonly retry: RetryRule;
  readonly hasProbe: boolean;

  // the unknown outcomes in a row, which the user's own "send it again" sets back to none
  readonly unknownStreak: number;
}

// Whether a send that waits to go again was scheduled under a rule its operation no longer has. A
// probe that found the send missing lets it go again under any rule.
export function isRepeatBarred(facts: RepeatFacts): boolean {
  return facts.retry.kind === 'never' && !facts.hasProbe && facts.unknownStreak > 0;
}
