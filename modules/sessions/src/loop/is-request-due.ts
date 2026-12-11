import type { LogRecord } from '@heynixie/log/records';
import { collectTurnRecords } from './collect-turn-records';
import type { CompactionFacts } from './pick-compaction';
import { pickCompaction } from './pick-compaction';
import { pickCompactionRefusal } from './pick-compaction-refusal';
import type { TurnFacts } from './pick-turn-end';
import { pickTurnEnd } from './pick-turn-end';
import type { StepState } from './types';

export interface RequestFacts {
  readonly turn: TurnFacts;
  readonly compaction: CompactionFacts;
}

// Takes the thread's records in sequence order. An overflow that a compaction cannot shrink, and a
// refused compaction that throws, go to the turn's request path before the limit, so the step ends
// with their step error there, as the step that stored them would have.
export function isRequestDue(
  state: StepState,
  records: readonly LogRecord[],
  facts: RequestFacts,
): boolean {
  if (state.kind !== 'needs_request') {
    return false;
  }

  const need = pickCompaction(records, facts.compaction);

  if (need?.kind === 'overflow_after_compaction') {
    return true;
  }

  if (need?.kind === 'compact' && isRefusalThrown(records, need.trigger)) {
    return true;
  }

  return pickTurnEnd(state, collectTurnRecords(records), facts.turn) === null;
}

// A refused compaction throws unless the model API refused a threshold compaction as the caller's
// fault, which leaves the turn on the transcript it has.
function isRefusalThrown(
  records: readonly LogRecord[],
  trigger: 'threshold' | 'overflow',
): boolean {
  const refusal = pickCompactionRefusal(records);

  return refusal !== null && (refusal.error === 'overflow' || trigger === 'overflow');
}
