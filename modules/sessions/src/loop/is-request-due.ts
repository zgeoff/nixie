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

// Takes the thread's records in sequence order. An overflow that a compaction cannot shrink goes to
// the turn's request path before the limit, so the step ends with overflow_after_compaction there,
// as the step that stored the overflow would have.
export function isRequestDue(
  state: StepState,
  records: readonly LogRecord[],
  facts: RequestFacts,
): boolean {
  if (state.kind !== 'needs_request') {
    return false;
  }

  if (pickCompaction(records, facts.compaction)?.kind === 'overflow_after_compaction') {
    return true;
  }

  return pickTurnEnd(state, collectTurnRecords(records), facts.turn) === null;
}
