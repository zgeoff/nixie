import type { LoopRecord } from '../state/types.ts';
import { dropOmittedTurns } from './drop-omitted-turns.ts';
import { collectOpenTurn } from './pick-step.ts';

// The shown items of every turn that ended since the last fresh start. The open turn's are left out,
// because no reply may have followed them yet.
export function collectEndedItems(records: readonly LoopRecord[]): string[] {
  const openTurnID = collectOpenTurn(records)?.turnID ?? null;

  return dropOmittedTurns(records).flatMap((record) =>
    record.kind === 'context' && !record.erased && record.turnID !== openTurnID
      ? record.shownItems
      : [],
  );
}
