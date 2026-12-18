import { match } from 'ts-pattern';
import type { HeldAsk } from '../../authoring/send-held-error.ts';
import { retryDelaysMs } from '../constants.ts';
import type { AttemptResult } from '../types.ts';

export type AttemptStep<Sent> =
  | { readonly kind: 'done'; readonly sent: Sent }
  | { readonly kind: 'failed'; readonly reason: string }
  | { readonly kind: 'retry'; readonly atMs: number }
  | { readonly kind: 'ask'; readonly reason: string; readonly ask: HeldAsk | null }
  | { readonly kind: 'unknown'; readonly reason: string };

export interface AttemptFacts {
  readonly attempt: number;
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
      reason: held.reason,
      ask: held.ask,
    }))
    .with({ kind: 'unknown' }, (unknown) => ({ kind: 'unknown', reason: unknown.reason }))
    .with({ kind: 'refused', canClear: false }, (refused) => ({
      kind: 'failed',
      reason: refused.reason,
    }))
    .with({ kind: 'refused', canClear: true }, (refused) => {
      const delayMs = retryDelaysMs[facts.attempt - 1];

      if (delayMs === undefined) {
        return { kind: 'failed', reason: 'retries-exhausted' };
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
