import type { InputOf } from '@heynixie/contract';
import type { ActionRecord } from '../../../system/activity/types.ts';

type QueuedSends = InputOf<'conversation.stop'>['sends'];

// The longest sentence that a Stop takes.
const longestSentence = 1000;

// The sends that wait in the queue, of actions asked before the time. Each has the words the page
// shows of it, which nixie keeps back for a private action.
export function collectQueuedSends(
  records: readonly ActionRecord[],
  beforeMs = Number.POSITIVE_INFINITY,
): QueuedSends {
  return records
    .filter((record) => record.atMs < beforeMs)
    .flatMap((record) => {
      // The cut can fall inside a character of two units, which leaves half of it.
      const sentence = record.summary?.sentence.slice(0, longestSentence).toWellFormed();

      return record.sends
        .filter((send) => send.outcome === 'pending' && send.state === 'queued')
        .map((send) =>
          sentence === undefined
            ? { actionID: record.id, sendID: send.sendID }
            : { actionID: record.id, sendID: send.sendID, sentence },
        );
    });
}
