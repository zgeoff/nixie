import type { Fired } from '@heynixie/threads';

export interface FiringFacts {
  // What holds the task or one of its runs: cause for a hold of its own, all for one on all of
  // nixie, which makes the firing wait and skips nothing.
  readonly heldBy: 'all' | 'cause' | null;
  readonly isRunning: boolean;

  // Whether its run waits for nothing but what it set itself to wait for. What happens may be that very
  // thing, so the run hears it.
  readonly isIdle: boolean;
  readonly whileRunning: Fired['whileRunning'];
}

// Why a task lets a firing go by, busy when the firing should come again once its work ends, or null
// when it hears it.
export function pickSkip(facts: FiringFacts): 'held' | 'working' | 'busy' | null {
  if (facts.heldBy === 'cause') {
    return 'held';
  }

  if (!facts.isRunning || facts.whileRunning === 'count') {
    return null;
  }

  if (facts.whileRunning === 'wait') {
    return 'busy';
  }

  return facts.isIdle ? null : 'working';
}
