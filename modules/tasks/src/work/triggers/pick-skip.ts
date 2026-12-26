import type { Fired } from '@heynixie/threads';
import { match } from 'ts-pattern';

export interface FiringFacts {
  // What holds the task or one of its runs: cause for a hold of its own, all for one on all of
  // nixie, which makes the firing wait and skips nothing.
  readonly heldBy: 'all' | 'cause' | null;
  readonly isRunning: boolean;

  // Whether its run waits for nothing but what it set itself to wait for.
  readonly isIdle: boolean;
  readonly whileRunning: Fired['whileRunning'];
}

// Why a task lets a firing go by, busy when the firing should come again once its work ends, or null
// when it hears it. A repeated time would wait for ever on a run that only waits, so it goes by. What a
// quiet conversation starts may be the very thing that such a run waits for, so the run hears it.
export function pickSkip(facts: FiringFacts): 'held' | 'working' | 'busy' | null {
  if (facts.heldBy === 'cause') {
    return 'held';
  }

  if (!facts.isRunning) {
    return null;
  }

  return match(facts.whileRunning)
    .with('count', () => null)
    .with('wait', () => (facts.isIdle ? 'working' : 'busy'))
    .with('skip', () => (facts.isIdle ? null : 'working'))
    .exhaustive();
}
