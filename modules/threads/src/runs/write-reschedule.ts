import type { WriteTx } from '@heynixie/kernel';
import { THREAD_KINDS, THREAD_SUBJECT_TYPE } from '../constants.ts';
import { readThreadRow } from '../state/read-thread-row.ts';
import type { ThreadsScope } from '../types.ts';

// Makes a thread with no turn open due now, one that waits for nothing included. A thread cut off
// mid-step is stepped anyway.
export async function writeReschedule(tx: WriteTx<ThreadsScope>, threadID: string): Promise<void> {
  const thread = await readThreadRow(tx, threadID);

  if (
    thread?.state !== 'open' ||
    thread.is_stepping === 1 ||
    thread.is_turn_open === 1 ||
    (thread.next_at_ms !== null && thread.next_at_ms <= tx.nowMs)
  ) {
    return;
  }

  await tx.append({
    kind: THREAD_KINDS.stepEnded,
    subject: { type: THREAD_SUBJECT_TYPE, id: threadID },
    clear: { nextAtMs: tx.nowMs, heardInterrupt: false, isTurnOpen: false },
  });
}
