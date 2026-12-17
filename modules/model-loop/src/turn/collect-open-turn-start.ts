import type { LoopRecord } from '../state/types.ts';
import { collectOpenTurn } from './pick-step.ts';

// The open turn's messages and context that are still readable. The renewal leaves them out of its
// history, so the turn's own messages still come last.
export function collectOpenTurnStart(records: readonly LoopRecord[]): LoopRecord[] {
  const turn = collectOpenTurn(records);

  if (turn === null) {
    return [];
  }

  return turn.records.filter(
    (record) =>
      (record.kind === 'input' || record.kind === 'context') &&
      record.turnID === turn.turnID &&
      !record.erased,
  );
}
