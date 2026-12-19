import { match } from 'ts-pattern';
import type { DescriptionField } from '../../types.ts';
import { retryDelaysMs } from '../constants.ts';
import type { AttemptResult, UnknownReason } from '../types.ts';

export type AttemptStep<Sent> =
  | { readonly kind: 'done'; readonly sent: Sent }
  | { readonly kind: 'failed'; readonly reason: string }
  | { readonly kind: 'retry'; readonly atMs: number }
  | {
      readonly kind: 'ask';
      readonly sentence: string;
      readonly fields: readonly DescriptionField[];
    }
  | { readonly kind: 'unknown'; readonly reason: string }

  // The service turned down the last scheduled try and every attempt before it, so nothing went out
  // and the user decides whether to try again.
  | { readonly kind: 'ask-refused'; readonly refusals: number; readonly refusal: string }

  // The tries ran out, and an earlier attempt may have gone out.
  | { readonly kind: 'ask-unknown'; readonly reason: UnknownReason };

export interface AttemptFacts {
  // the attempts that count toward the retry schedule, this one included
  readonly attempt: number;

  // the earlier attempts the service turned down, never counting one that asked the user
  readonly earlierRefusals: number;

  // every earlier attempt was refused or asked the user, so none of them went out
  readonly hasOnlyEarlierRefusals: boolean;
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
    }))
    .with({ kind: 'unknown' }, (unknown) => ({ kind: 'unknown', reason: unknown.reason }))
    .with({ kind: 'refused', canClear: false }, (refused) => ({
      kind: 'failed',
      reason: refused.reason,
    }))
    .with({ kind: 'refused', canClear: true }, (refused) => {
      const delayMs = retryDelaysMs[facts.attempt - 1];

      if (delayMs === undefined) {
        return facts.hasOnlyEarlierRefusals
          ? { kind: 'ask-refused', refusals: facts.earlierRefusals + 1, refusal: refused.reason }
          : { kind: 'ask-unknown', reason: 'retries-exhausted' };
      }

      // A service's hint can be NaN or Infinity, such as an HTTP-date Retry-After read as a number.
      const hintMs =
        refused.retryAfterMs !== null && Number.isFinite(refused.retryAfterMs)
          ? refused.retryAfterMs
          : 0;

      const hintedAtMs = Math.ceil(facts.nowMs + Math.max(delayMs, hintMs));

      // A hint so large the time is no longer a safe integer would fail the event's schema.
      return {
        kind: 'retry',
        atMs: Number.isSafeInteger(hintedAtMs) ? hintedAtMs : facts.nowMs + delayMs,
      };
    })
    .exhaustive();
}
