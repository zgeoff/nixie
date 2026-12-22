import type { Fired } from '@heynixie/threads';

export interface FiringFacts {
  // What holds the task or one of its runs: cause for a hold of its own, all for one on all of
  // nixie, which makes the firing wait and skips nothing.
  readonly heldBy: 'all' | 'cause' | null;
  readonly isRunning: boolean;
  readonly whileRunning: Fired['whileRunning'];
}

// Why a task lets a firing go by, or null when it hears it.
export function pickSkip(facts: FiringFacts): 'held' | 'running' | null {
  if (facts.heldBy === 'cause') {
    return 'held';
  }

  if (facts.heldBy === 'all') {
    return null;
  }

  return facts.isRunning && facts.whileRunning === 'skip' ? 'running' : null;
}
