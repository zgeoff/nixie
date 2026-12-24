import type { LoopRecord } from '../state/types.ts';

// The message a renewal reads after: the one before the newest summary's turn, or the one
// the newest renewal read after, so a renewal reads only what the summary does not hold. A wake is
// no message. Null reads the thread from its start.
export function pickHistoryAnchor(records: readonly LoopRecord[]): string | null {
  const index = records.findLastIndex(
    (record) => record.kind === 'compacted' || record.kind === 'renewed',
  );

  const opening = records[index];

  if (opening === undefined) {
    return null;
  }

  if (opening.kind === 'renewed') {
    return opening.afterMessageID;
  }

  const turnID = opening.kind === 'compacted' ? opening.turnID : null;

  const before = records
    .slice(0, index)
    .findLast(
      (record) =>
        record.kind === 'cursor' ||
        (record.kind === 'input' &&
          !record.wake &&
          record.isReadAgain !== true &&
          record.turnID !== turnID),
    );

  return before?.kind === 'cursor' || (before?.kind === 'input' && !before.wake)
    ? before.messageID
    : null;
}
