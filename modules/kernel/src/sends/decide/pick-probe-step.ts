import { match } from 'ts-pattern';
import type { ProbeResult } from '../../types.ts';
import { retryDelaysMs } from '../constants.ts';
import type { UnknownReason } from '../types.ts';
import { pickLookAt } from './pick-look-at.ts';
import { pickNextTryAt } from './pick-next-try-at.ts';
import { pickRepeatStep } from './pick-repeat-step.ts';
import type { RepeatFacts } from './pick-repeat-step.ts';

export type ProbeStep<Sent> =
  | { readonly kind: 'done'; readonly sent: Sent | null }
  | { readonly kind: 'retry'; readonly atMs: number }

  // Proven that nothing went out, with no try left.
  | { readonly kind: 'never-went' }
  | { readonly kind: 'look-again'; readonly atMs: number }
  | { readonly kind: 'give-up'; readonly reason: UnknownReason };

export interface ProbeFacts extends Omit<RepeatFacts, 'hasProbe'> {
  // an attempt or a probe said that the service has the work
  readonly isWorking: boolean;

  // the probes in a row before this one that could not tell since
  readonly failedLooks: number;
}

export function pickProbeStep<Sent>(probe: ProbeResult<Sent>, facts: ProbeFacts): ProbeStep<Sent> {
  return match<ProbeResult<Sent>, ProbeStep<Sent>>(probe)
    .with({ kind: 'landed' }, (landed) => ({ kind: 'done', sent: landed.sent }))
    .with({ kind: 'missing' }, () => {
      if (facts.isAnswered) {
        return { kind: 'retry', atMs: facts.nowMs };
      }

      return facts.attempts < facts.tries
        ? { kind: 'retry', atMs: pickNextTryAt(facts.nowMs, facts.attempts) }
        : { kind: 'never-went' };
    })
    .with({ kind: 'working' }, (working) => ({
      kind: 'look-again',
      atMs: pickLookAt(working.lookAtMs, facts.nowMs),
    }))
    .with({ kind: 'unknown' }, () => {
      if (!facts.isWorking) {
        return pickRepeatStep({ ...facts, hasProbe: true });
      }

      return facts.failedLooks < retryDelaysMs.length
        ? { kind: 'look-again', atMs: pickNextTryAt(facts.nowMs, facts.failedLooks + 1) }
        : { kind: 'give-up', reason: 'probe-unknown' };
    })
    .exhaustive();
}
