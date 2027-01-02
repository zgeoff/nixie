import type { LoopRecord } from '../state/types.ts';
import { collectOpenTurnStart } from './collect-open-turn-start.ts';
import { findLastReadMessageID } from './find-last-read-message-id.ts';
import type { HistoryEnd } from './pick-recent-messages.ts';

// Where a renewal's messages end. The open turn's kept messages follow the renewal, so the history
// stops just before them; otherwise it runs through the newest message the transcript read.
export function pickHistoryEnd(records: readonly LoopRecord[]): HistoryEnd | null {
  const kept = collectOpenTurnStart(records).find((record) => record.kind === 'input');

  if (kept?.kind === 'input' && !kept.wake) {
    return { messageID: kept.messageID, isIncluded: false };
  }

  const messageID = findLastReadMessageID(records);

  return messageID === null ? null : { messageID, isIncluded: true };
}
