import { match } from 'ts-pattern';
import type { RetryRule } from '../../types.ts';
import { retryDelaysMs, unknownStreakLimit } from '../constants.ts';
import { hasRetryLeft } from '../has-retry-left.ts';
import type { UnknownReason } from '../types.ts';

export type UnknownStep =
  | { readonly kind: 'probe'; readonly atMs: number }
  | { readonly kind: 'retry'; readonly atMs: number }
  | { readonly kind: 'ask'; readonly reason: UnknownReason };

export interface UnknownFacts {
  readonly retry: RetryRule;
  readonly hasProbe: boolean;

  // the unknown outcomes in a row, this one included
  readonly streak: number;
  readonly attempts: number;
  readonly firstAttemptAtMs: number;
  readonly lastAttemptAtMs: number;
  readonly settlesWithinMs: number;
  readonly nowMs: number;
}

export function pickUnknownStep(facts: UnknownFacts): UnknownStep {
  if (facts.streak >= unknownStreakLimit) {
    return { kind: 'ask', reason: 'unknown-streak' };
  }

  if (!hasRetryLeft(facts.attempts)) {
    return { kind: 'ask', reason: 'retries-exhausted' };
  }

  if (facts.hasProbe) {
    return { kind: 'probe', atMs: facts.lastAttemptAtMs + facts.settlesWithinMs };
  }

  // An outage gives one unknown after another, so a retry waits the schedule's delay, as after a
  // refusal, and a short outage does not use up the streak in milliseconds.
  const retryAtMs = facts.nowMs + (retryDelaysMs[facts.attempts - 1] ?? 0);

  return match<RetryRule, UnknownStep>(facts.retry)
    .with({ kind: 'never' }, () => ({ kind: 'ask', reason: 'no-retry' }))
    .with({ kind: 'repeatable' }, () => ({ kind: 'retry', atMs: retryAtMs }))
    .with({ kind: 'with-key' }, (rule) =>
      retryAtMs - facts.firstAttemptAtMs < rule.windowMs
        ? { kind: 'retry', atMs: retryAtMs }
        : { kind: 'ask', reason: 'key-expired' },
    )
    .exhaustive();
}
