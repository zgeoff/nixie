import { match } from 'ts-pattern';
import type { DescriptionField } from '../../types.ts';
import type { AttemptResult, UnknownReason } from '../types.ts';
import { pickLookAt } from './pick-look-at.ts';
import { pickNextTryAt } from './pick-next-try-at.ts';

export type AttemptStep<Sent> =
  | { readonly kind: 'done'; readonly sent: Sent }
  | { readonly kind: 'failed'; readonly reason: string; readonly mayHaveGone: boolean }
  | { readonly kind: 'retry'; readonly atMs: number }
  | {
      readonly kind: 'ask';
      readonly sentence: string;
      readonly fields: readonly DescriptionField[];
      readonly mayHaveChanged: boolean;
    }
  | { readonly kind: 'working'; readonly lookAtMs: number }
  | { readonly kind: 'unknown' }

  // A refusal ended the send, and an earlier attempt may have gone.
  | { readonly kind: 'give-up'; readonly reason: UnknownReason; readonly words: string };

export interface AttemptFacts {
  // the attempts that count toward the tries, this one included
  readonly attempts: number;
  readonly tries: number;
  readonly hasProbe: boolean;

  // an earlier attempt was neither refused nor proven missing
  readonly mayHaveGone: boolean;
  readonly nowMs: number;
}

export function pickAttemptStep<Sent>(
  result: AttemptResult<Sent>,
  facts: AttemptFacts,
): AttemptStep<Sent> {
  return match<AttemptResult<Sent>, AttemptStep<Sent>>(result)
    .with({ kind: 'sent' }, (sent) => ({ kind: 'done', sent: sent.sent }))
    .with({ kind: 'held' }, (held) => ({
      kind: 'ask',
      sentence: held.sentence,
      fields: held.fields,
      mayHaveChanged: held.mayHaveChanged,
    }))
    .with({ kind: 'unknown' }, () => ({ kind: 'unknown' }))
    .with({ kind: 'working' }, (working) =>
      facts.hasProbe
        ? { kind: 'working', lookAtMs: pickLookAt(working.lookAtMs, facts.nowMs) }
        : { kind: 'unknown' },
    )
    .with({ kind: 'refused', mayHaveChanged: true }, (refused) => ({
      kind: 'failed',
      reason: refused.reason,
      mayHaveGone: true,
    }))
    .with({ kind: 'refused', canClear: false }, (refused) =>
      facts.mayHaveGone
        ? { kind: 'give-up', reason: 'refused', words: refused.reason }
        : { kind: 'failed', reason: refused.reason, mayHaveGone: false },
    )
    .with({ kind: 'refused', canClear: true }, (refused) => {
      if (facts.attempts >= facts.tries) {
        const words = `it kept failing and ran out of retries: ${refused.reason}`;

        return facts.mayHaveGone
          ? { kind: 'give-up', reason: 'retries-exhausted', words }
          : { kind: 'failed', reason: words, mayHaveGone: false };
      }

      const nextAtMs = pickNextTryAt(facts.nowMs, facts.attempts);

      // A service's hint can be NaN or Infinity, such as an HTTP-date Retry-After read as a number,
      // and one so large that the time is no safe integer would fail the event's schema.
      const hintedAtMs = Math.ceil(facts.nowMs + (refused.retryAfterMs ?? 0));

      return {
        kind: 'retry',
        atMs: Number.isSafeInteger(hintedAtMs) ? Math.max(nextAtMs, hintedAtMs) : nextAtMs,
      };
    })
    .exhaustive();
}
