import type { LoopRecord } from '../state/types.ts';
import { collectRebuiltTurn } from './collect-rebuilt-turn.ts';
import { isKeptInCompaction } from './is-kept-in-compaction.ts';

// The records that the next request shows whole, pictures included, in the log's order. What came before
// a summary or a rebuild shows as words alone, apart from what the turn that goes on keeps.
export function pickSentRecords(records: readonly LoopRecord[]): readonly LoopRecord[] {
  const openingIndex = records.findLastIndex(
    (record) => record.kind === 'compacted' || record.kind === 'renewed',
  );

  const opening = records[openingIndex];
  const before = records.slice(0, Math.max(openingIndex, 0));
  const after = records.slice(openingIndex + 1);

  if (opening?.kind === 'renewed') {
    return [...collectRebuiltTurn(before, opening.reason), ...after];
  }

  if (opening?.kind === 'compacted') {
    const turnID = opening.turnID;

    const current = before.filter(
      (record) =>
        turnID !== null &&
        'turnID' in record &&
        record.turnID === turnID &&
        isKeptInCompaction(record),
    );

    return [...current, ...after];
  }

  return records;
}
