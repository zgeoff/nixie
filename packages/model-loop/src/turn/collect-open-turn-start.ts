import type { LoopRecord } from '../state/types.ts';
import { collectOpenTurn } from './pick-step.ts';

// The open turn's messages, context and settled holds that a clear kept, because they came after the
// forget. The renewal leaves them out, so the turn's own messages still come last.
export function collectOpenTurnStart(records: readonly LoopRecord[]): LoopRecord[] {
  const turn = collectOpenTurn(records);

  if (turn === null) {
    return [];
  }

  return turn.records.filter(
    (record) =>
      (record.kind === 'input' || record.kind === 'context' || record.kind === 'settled') &&
      record.turnID === turn.turnID &&
      !record.erased,
  );
}
