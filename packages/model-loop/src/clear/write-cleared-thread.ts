import type { WriteTx } from '@heynixie/core';
import { LOOP_KINDS } from '../constants.ts';
import { readForgets } from '../state/read-forgets.ts';
import { readThreadRecords } from '../state/read-thread-records.ts';
import { appendLoopEvent } from '../turn/append-loop-event.ts';
import type { ClearedOpen } from '../types.ts';
import { collectStaleRecords } from './collect-stale-records.ts';

// Erases each stale record of the thread one event at a time, so the erasures are upkeep and no
// other feature reads them as a forget, and marks the thread for renewal.
export function writeClearedThread(tx: WriteTx, threadID: string): void {
  const stale = collectStaleRecords(readThreadRecords(tx, threadID), readForgets(tx));

  if (stale === null) {
    return;
  }

  for (const eventID of stale.eventIDs) {
    tx.erase({ eventID });
  }

  appendLoopEvent(tx, threadID, LOOP_KINDS.cleared, {
    open: {
      reason: 'forget',
      forgetSeq: stale.forgetSeq,
      untracedSummaries: stale.untracedSummaries,
    } satisfies ClearedOpen,
    payload: {},
  });
}
