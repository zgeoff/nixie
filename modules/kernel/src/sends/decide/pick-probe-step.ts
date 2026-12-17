import { match } from 'ts-pattern';
import type { ProbeResult, RetryRule } from '../../types.ts';
import { retryDelaysMs } from '../constants.ts';
import { hasRetryLeft } from '../has-retry-left.ts';
import type { UnknownReason } from '../types.ts';

export type ProbeStep<Sent> =
  | { readonly kind: 'done'; readonly sent: Sent | null }
  | { readonly kind: 'retry'; readonly atMs: number }
  | { readonly kind: 'ask'; readonly reason: UnknownReason };

export interface ProbeFacts {
  readonly retry: RetryRule;
  readonly attempts: number;
  readonly nowMs: number;
}

// A missing send is attempted again at once while the schedule allows. An unknown answer goes to the
// owner, except for a repeatable send, which the kernel repeats after the schedule's delay.
export function pickProbeStep<Sent>(probe: ProbeResult<Sent>, facts: ProbeFacts): ProbeStep<Sent> {
  const canRetry = hasRetryLeft(facts.attempts);

  return match<ProbeResult<Sent>, ProbeStep<Sent>>(probe)
    .with({ kind: 'landed' }, (landed) => ({ kind: 'done', sent: landed.sent }))
    .with({ kind: 'missing' }, () =>
      canRetry
        ? { kind: 'retry', atMs: facts.nowMs }
        : { kind: 'ask', reason: 'retries-exhausted' },
    )
    .with({ kind: 'unknown' }, () => {
      if (!canRetry) {
        return { kind: 'ask', reason: 'retries-exhausted' };
      }

      return facts.retry.kind === 'repeatable'
        ? { kind: 'retry', atMs: facts.nowMs + (retryDelaysMs[facts.attempts - 1] ?? 0) }
        : { kind: 'ask', reason: 'probe-unknown' };
    })
    .exhaustive();
}
