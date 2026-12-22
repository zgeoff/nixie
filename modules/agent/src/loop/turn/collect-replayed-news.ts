import type { LoopRecord } from '../state/types.ts';

// The news records that a rebuilt transcript tells again: those since the turn of the oldest message
// it carries, apart from the open turn's, which stay beside its own messages.
export function collectReplayedNews(
  records: readonly LoopRecord[],
  oldestMessageID: string | undefined,
  openTurnID: string | null,
): readonly LoopRecord[] {
  const oldest = records.find(
    (record) => oldestMessageID !== undefined && hasMessage(record, oldestMessageID),
  );

  if (oldest === undefined || !('turnID' in oldest)) {
    return [];
  }

  const opening = records.find((record) => 'turnID' in record && record.turnID === oldest.turnID);

  return records.filter(
    (record) =>
      record.kind === 'news' &&
      record.turnID !== openTurnID &&
      record.seq >= (opening ?? oldest).seq,
  );
}

function hasMessage(record: LoopRecord, messageID: string): boolean {
  if (record.kind === 'input') {
    return !record.wake && record.messageID === messageID;
  }

  if (record.kind === 'message') {
    return record.reply?.id === messageID;
  }

  return record.kind === 'turn-ended' && record.noticeID === messageID;
}
