import type { LoopRecord } from '../state/types.ts';
import { BATCH_LIMIT } from './pick-batch.ts';

// How many more messages an open turn's next request takes, and the place in the log before which a
// message that is still unread waits for the next turn.
export interface TurnRoom {
  readonly count: number;
  readonly leftBeforeSeq: number;
}

// The messages since the turn's newest answer are the ones that its next request brings the model. What
// a full request left behind opens the next turn, even once this one has been answered, so the model
// acts on its work before it reads on. A forgotten message brings the model nothing, so it takes no room.
export function pickTurnRoom(records: readonly LoopRecord[]): TurnRoom {
  let count = BATCH_LIMIT;
  let leftBeforeSeq = 0;

  // The same, with the messages forgotten since. A request that is over had no room for what was left,
  // whatever was forgotten later.
  let sentCount = BATCH_LIMIT;
  let sentBeforeSeq = 0;

  for (const record of records) {
    if (record.kind === 'message' || record.kind === 'turn-ended') {
      leftBeforeSeq = Math.max(leftBeforeSeq, sentBeforeSeq);
      count = BATCH_LIMIT;
      sentCount = BATCH_LIMIT;
    }

    // Its pictures had no room, so no record of the turn's messages holds its place.
    if (record.kind === 'request-started' && record.leftBeforeSeq !== undefined) {
      sentBeforeSeq = Math.max(sentBeforeSeq, record.leftBeforeSeq);
    }

    if (record.kind === 'input' && !record.wake) {
      const isEnd = record.endsBatch === true;

      sentCount = isEnd ? 0 : sentCount - 1;
      sentBeforeSeq = sentCount <= 0 ? record.seq : sentBeforeSeq;

      if (!record.erased) {
        count = isEnd ? 0 : count - 1;
        leftBeforeSeq = count === 0 ? record.seq : leftBeforeSeq;
      }
    }
  }

  return { count, leftBeforeSeq };
}
