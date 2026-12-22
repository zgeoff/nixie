import type { LogRecord } from '@heynixie/log/records';
import { collectTurnRecords } from './collect-turn-records';
import type { CompactionFacts } from './pick-compaction';
import { pickCompaction } from './pick-compaction';
import type { TurnFacts } from './pick-turn-end';
import { pickTurnEnd } from './pick-turn-end';
import type { StepState } from './types';

export interface RequestFacts {
  readonly turn: TurnFacts;
  readonly compaction: CompactionFacts;
}

// Takes the thread's records in sequence order. An overflow that a rebuild cannot shrink goes to the
// turn's request path before the limit, so the step ends with its step error there, as the step
// that stored it would have.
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

  return pickTurnEnd(state, collectTurnRecords(records), facts.turn) === null;
}
