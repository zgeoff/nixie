import type { WorkContext } from '@heynixie/core';
import { LOOP_KINDS } from '../constants.ts';
import { writeClearedThread } from './write-cleared-thread.ts';

// Clears every thread that still holds words from before the newest forget, including threads no
// worker runs now, such as an ended task, so no transcript keeps a copy until its next turn.
export function runTranscriptClearing(ctx: WorkContext): Promise<void> {
  ctx.transaction((tx) => {
    const threadIDs = tx
      .all(
        `SELECT DISTINCT thread_id FROM loop_records
         WHERE erased = 0
           AND seq < (SELECT MAX(seq) FROM loop_forgets)
           AND (kind IN (?, ?, ?, ?, ?, ?)
             OR (kind = ? AND json_extract(open_json, '$.unlinked') = 1))`,
        LOOP_KINDS.input,
        LOOP_KINDS.context,
        LOOP_KINDS.message,
        LOOP_KINDS.callInput,
        LOOP_KINDS.callEnded,
        LOOP_KINDS.renewed,
        LOOP_KINDS.compacted,
      )
      .flatMap((row) => {
        const threadID = row['thread_id'];

        return typeof threadID === 'string' ? [threadID] : [];
      });

    for (const threadID of threadIDs) {
      writeClearedThread(tx, threadID);
    }
  });

  return Promise.resolve();
}
