import { match } from 'ts-pattern';
import type { RetryRule } from '../../types.ts';
import { unknownStreakLimit } from '../constants.ts';
import type { UnknownReason } from '../types.ts';
import { pickNextTryAt } from './pick-next-try-at.ts';

export type RepeatStep =
  | { readonly kind: 'retry'; readonly atMs: number }
  | { readonly kind: 'give-up'; readonly reason: UnknownReason };

export interface RepeatFacts {
  readonly retry: RetryRule;

  // the user answered what the latest attempt asked midway, so the next one goes on with its work
  readonly isAnswered: boolean;

  // whether a probe looked first and could not tell, which a held key says nothing about
  readonly hasProbe: boolean;

  // the store came back from a copy, which may hold an older key
  readonly isRestored: boolean;

  // the unknown outcomes in a row, the latest included
  readonly streak: number;
  readonly attempts: number;
  readonly tries: number;
  readonly keyFirstAttemptAtMs: number;
  readonly nowMs: number;
}

// Whether a send that may have gone goes again with no proof that it is missing, because a repeat
// does no harm or because the service waits for the user's answer.
export function pickRepeatStep(facts: RepeatFacts): RepeatStep {
  if (facts.isAnswered) {
    return { kind: 'retry', atMs: facts.nowMs };
  }

  const atMs = pickNextTryAt(facts.nowMs, facts.attempts);

  const step = match<RetryRule, RepeatStep>(facts.retry)
    .with({ kind: 'repeatable' }, () => ({ kind: 'retry', atMs }))
    .with({ kind: 'never' }, { kind: 'with-key' }, (rule) =>
      facts.hasProbe
        ? { kind: 'give-up', reason: 'probe-unknown' }
        : pickKeyStep(rule, facts, atMs),
    )
    .exhaustive();

  if (step.kind === 'give-up') {
    return step;
  }

  if (facts.streak >= unknownStreakLimit) {
    return { kind: 'give-up', reason: 'unknown-streak' };
  }

  return facts.attempts < facts.tries ? step : { kind: 'give-up', reason: 'retries-exhausted' };
}

function pickKeyStep(
  rule: Exclude<RetryRule, { kind: 'repeatable' }>,
  facts: RepeatFacts,
  atMs: number,
): RepeatStep {
  if (rule.kind === 'never') {
    return { kind: 'give-up', reason: 'no-retry' };
  }

  if (facts.isRestored) {
    return { kind: 'give-up', reason: 'restored' };
  }

  return atMs - facts.keyFirstAttemptAtMs < rule.windowMs
    ? { kind: 'retry', atMs }
    : { kind: 'give-up', reason: 'key-expired' };
}
