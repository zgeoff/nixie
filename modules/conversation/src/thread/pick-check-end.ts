import type { ModelTurnEnd } from '@heynixie/agent';
import { match } from 'ts-pattern';

export interface CheckFacts {
  readonly outcome: ModelTurnEnd['outcome'];
  readonly openQuestions: number;

  // Messages the check has not read.
  readonly unread: number;

  // Triggers and late answers it waits for.
  readonly waits: number;

  // Threads it waits to hear back from.
  readonly replyWaits: number;
}

// What a check comes to once a turn of it is over. An interrupted turn goes on with a new one.
export function pickCheckEnd(facts: CheckFacts): 'goes-on' | 'finished' | 'failed' {
  return match(facts.outcome)
    .returnType<'goes-on' | 'finished' | 'failed'>()
    .with('interrupted', () => 'goes-on')
    .with('failed', 'limit', () => 'failed')
    .with('finished', () => {
      const pending = facts.openQuestions + facts.unread + facts.waits + facts.replyWaits;

      return pending > 0 ? 'goes-on' : 'finished';
    })
    .exhaustive();
}
