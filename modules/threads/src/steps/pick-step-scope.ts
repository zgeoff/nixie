import type { AnyScope } from '@heynixie/kernel';
import type { RunnerOptions } from '../types.ts';

export type RunsWhileHeld = RunnerOptions<AnyScope>['runsWhileHeld'];

// What may start a step of a thread now. any: every wake. user: a message of the user's, and what
// finishes the turn it opened. none: nothing.
export type StepScope = 'any' | 'user' | 'none';

// The part of the kernel's cause state that says how far the hold on the cause reaches.
interface HeldScope {
  readonly scope: 'all' | 'cause';
}

// Read from the hold that the kernel reads on the thread's cause, where a hold on a subject of the
// cause comes ahead of one on all of nixie. A runner goes on through a hold on all of nixie alone.
export function pickStepScope(held: HeldScope | null, runsWhileHeld: RunsWhileHeld): StepScope {
  if (held === null) {
    return 'any';
  }

  if (held.scope === 'cause' || runsWhileHeld === undefined) {
    return 'none';
  }

  return runsWhileHeld === 'user' ? 'user' : 'any';
}
