import type { TurnOutcome } from '@heynixie/agent';
import type { RunMeter } from '../../types.ts';

export interface TurnFacts {
  readonly outcome: TurnOutcome;

  // The limit the run reached, or null while it has room.
  readonly meter: RunMeter | null;

  // What the run still waits for: cards of its own, answers to what it asked, reports, messages that wake the
  // thread and no turn has read yet, and triggers it set to wake itself.
  readonly openQuestions: number;
  readonly openAsks: number;

  // How many tasks that it started still work for it.
  readonly openStarted: number;
  readonly waiting: number;
  readonly ownWaits: number;
}

// goes-on: the run works on, or waits for something of its own. held: it is at its limit.
// reported-held: its work is done and its report goes out, and it is at its limit. cut: the turn made
// as many requests as one turn may.
export type RunEnd = 'goes-on' | 'held' | 'reported-held' | 'done' | 'failed' | 'cut';

// What a run comes to as one of its turns ends.
export function pickRunEnd(facts: TurnFacts): RunEnd {
  const isWaiting =
    facts.openQuestions + facts.openAsks + facts.openStarted + facts.waiting + facts.ownWaits > 0;

  if (facts.outcome === 'finished' && !isWaiting) {
    return facts.meter === null ? 'done' : 'reported-held';
  }

  if (facts.meter !== null) {
    return 'held';
  }

  if (facts.outcome === 'finished' || facts.outcome === 'interrupted') {
    return 'goes-on';
  }

  return facts.outcome === 'failed' ? 'failed' : 'cut';
}
