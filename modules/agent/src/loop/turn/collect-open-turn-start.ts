import type { LoopRecord } from '../state/types.ts';
import { collectOpenTurn } from './pick-step.ts';

// The open turn's messages and news that are still readable. The renewal leaves them out of its history, so
// the turn's own messages still come last. Its context stays behind, and is read again.
export function collectOpenTurnStart(records: readonly LoopRecord[]): LoopRecord[] {
  const turn = collectOpenTurn(records);

  if (turn === null) {
    return [];
  }

  return turn.records.filter(
    (record) =>
      (record.kind === 'input' || record.kind === 'news') &&
      record.turnID === turn.turnID &&
      !record.erased,
  );
}
