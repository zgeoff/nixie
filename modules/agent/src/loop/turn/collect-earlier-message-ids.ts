import type { LoopRecord } from '../state/types.ts';

// The messages that the transcripts before a fresh start read or sent, which no rebuild of the
// current one brings back.
export function collectEarlierMessageIDs(
  current: readonly LoopRecord[],
  all: readonly LoopRecord[],
): ReadonlySet<string> {
  const kept = new Set(current.map((record) => record.eventID));

  return new Set(
    all
      .filter((record) => !kept.has(record.eventID))
      .flatMap((record) => {
        if (record.kind === 'input') {
          return record.wake ? [] : [record.messageID];
        }

        if (record.kind === 'message') {
          return record.reply === null ? [] : [record.reply.id];
        }

        return record.kind === 'turn-ended' && record.noticeID !== undefined
          ? [record.noticeID]
          : [];
      }),
  );
}
