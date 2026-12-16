import type { WriteTx } from '@heynixie/core';
import { collectOpenTurn } from '../turn/pick-step.ts';
import { collectPendingWakes } from './collect-pending-wakes.ts';
import { readThreadRecords } from './read-thread-records.ts';

// When the thread's last turn ended, so a trigger can wake a thread that has sat idle. null while
// a turn is open, while a wake waits to be read, or before the thread's first turn.
export function readIdleSinceMs(tx: WriteTx, threadID: string): number | null {
  const records = readThreadRecords(tx, threadID);

  if (collectOpenTurn(records) !== null || collectPendingWakes(records).length > 0) {
    return null;
  }

  return records.findLast((record) => record.kind === 'turn-ended')?.atMs ?? null;
}
