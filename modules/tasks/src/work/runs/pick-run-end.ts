import type { TurnOutcome } from '@heynixie/agent';
import type { RunMeter } from '../../types.ts';

export interface TurnFacts {
  readonly outcome: TurnOutcome;

  // The limit the run reached, or null while it has room.
  readonly meter: RunMeter | null;
  readonly openQuestions: number;

  // Messages that wake the thread and no turn has read yet.
  readonly waiting: number;

  // Waits that would end with the run, because its thread does.
  readonly waits: number;
}

// goes-on: the run works on, or waits for an answer, its next message or something it set a wait for.
// held: it is at its limit. cut: the turn made as many requests as one turn may.
export type RunEnd = 'goes-on' | 'held' | 'done' | 'failed' | 'cut';

// What a run comes to as one of its turns ends. A run whose last answer came on the request that
// reached its limit is done all the same.
export function pickRunEnd(facts: TurnFacts): RunEnd {
  const isWaiting = facts.openQuestions > 0 || facts.waiting > 0 || facts.waits > 0;

  if (facts.outcome === 'finished' && !isWaiting) {
    return 'done';
  }

  if (facts.meter !== null) {
    return 'held';
  }

  if (facts.outcome === 'finished' || facts.outcome === 'interrupted') {
    return 'goes-on';
  }

  return facts.outcome === 'failed' ? 'failed' : 'cut';
}
