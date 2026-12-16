import type { WriteTx } from '@heynixie/core';
import { LOOP_KINDS } from '../constants.ts';
import { appendLoopEvent } from '../turn/append-loop-event.ts';
import type { WakeItem } from '../types.ts';

// Queues a wake for the thread's next inbox read. A repeat of the key adds nothing, so a trigger
// that checks again before the wake is read wakes the thread once.
export function writeWake(tx: WriteTx, item: WakeItem): void {
  const known = tx.get(
    `SELECT 1 AS found FROM loop_records
      WHERE thread_id = ? AND kind = ? AND json_extract(open_json, '$.key') = ?`,
    item.threadID,
    LOOP_KINDS.wake,
    item.key,
  );

  if (known !== undefined) {
    return;
  }

  appendLoopEvent(tx, item.threadID, LOOP_KINDS.wake, {
    open: { key: item.key },
    payload: { text: item.text },
  });
}
