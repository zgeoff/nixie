import { match } from 'ts-pattern';
import type { ProbeResult } from '../../types.ts';
import type { UnknownReason } from '../types.ts';
import { pickNextTryAt } from './pick-next-try-at.ts';
import { pickRepeatStep } from './pick-repeat-step.ts';
import type { RepeatFacts } from './pick-repeat-step.ts';

export type ProbeStep<Sent> =
  | { readonly kind: 'done'; readonly sent: Sent | null }
  | { readonly kind: 'retry'; readonly atMs: number }

  // Proven that nothing went out, with no try left.
  | { readonly kind: 'never-went' }
  | { readonly kind: 'give-up'; readonly reason: UnknownReason };

export type ProbeFacts = Omit<RepeatFacts, 'hasProbe'>;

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
    .with({ kind: 'unknown' }, () => pickRepeatStep({ ...facts, hasProbe: true }))
    .exhaustive();
}
