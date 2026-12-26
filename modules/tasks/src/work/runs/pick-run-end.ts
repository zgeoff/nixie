import type { TurnOutcome } from '@heynixie/agent';

export interface TurnFacts {
  readonly outcome: TurnOutcome;

  // What the run still waits for: cards of its own, answers to what it asked, messages that wake the
  // thread and no turn has read yet, and triggers it set to wake itself.
  readonly openQuestions: number;
  readonly openAsks: number;
  readonly waiting: number;
  readonly ownWaits: number;
}

// goes-on: the run works on, or waits for something of its own. cut: the turn made as many requests as
// one turn may.
export type RunEnd = 'goes-on' | 'done' | 'failed' | 'cut';

// What a run comes to as one of its turns ends.
export function pickRunEnd(facts: TurnFacts): RunEnd {
  const isWaiting = facts.openQuestions + facts.openAsks + facts.waiting + facts.ownWaits > 0;

  if (facts.outcome === 'finished') {
    return isWaiting ? 'goes-on' : 'done';
  }

  if (facts.outcome === 'interrupted') {
    return 'goes-on';
  }

  return facts.outcome === 'failed' ? 'failed' : 'cut';
}
