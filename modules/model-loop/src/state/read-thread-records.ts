import type { WriteTx } from '@heynixie/core';
import { parseLoopRecord } from './parse-loop-record.ts';
import type { LoopRecord } from './types.ts';

// Every record of the thread, in seq order. The rows hold no words, so this reads no payload.
export function readThreadRecords(tx: WriteTx, threadID: string): readonly LoopRecord[] {
  return tx
    .all(
      'SELECT event_id, seq, at_ms, kind, open_json, erased FROM loop_records WHERE thread_id = ? ORDER BY seq',
      threadID,
    )
    .map((row) => parseLoopRecord(row));
}
