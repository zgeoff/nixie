import type { WriteTx } from '@heynixie/kernel';
import { THREAD_KINDS, THREAD_SUBJECT_TYPE } from '../constants.ts';
import { readThreadRow } from '../state/read-thread-row.ts';
import type { ThreadsScope } from '../types.ts';

// Brings the next look of a thread that waits for a time forward to now. A thread that waits for
// nothing keeps none.
export async function writeLookDue(tx: WriteTx<ThreadsScope>, threadID: string): Promise<void> {
  const thread = await readThreadRow(tx, threadID);

  if (
    thread?.state !== 'open' ||
    thread.is_stepping === 1 ||
    thread.next_at_ms === null ||
    thread.next_at_ms <= tx.nowMs
  ) {
    return;
  }

  await tx.append({
    kind: THREAD_KINDS.stepEnded,
    subject: { type: THREAD_SUBJECT_TYPE, id: threadID },
    clear: {
      nextAtMs: tx.nowMs,
      heardInterrupt: false,
      isTurnOpen: thread.is_turn_open === 1,
    },
  });
}
