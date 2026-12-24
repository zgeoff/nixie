import type { ReadTx, SubjectRef } from '@heynixie/kernel';
import { findAskingThread } from '../find-asking-thread.ts';
import { readThreadRow } from '../state/read-thread-row.ts';
import type { ThreadRow } from '../state/read-thread-row.ts';
import type { ThreadsScope } from '../types.ts';

// The thread that asks, or null when no thread does.
export async function readCallingThread(
  tx: ReadTx<ThreadsScope>,
  cause: readonly SubjectRef[],
): Promise<ThreadRow | null> {
  const threadID = findAskingThread(cause);

  if (threadID === null) {
    return null;
  }

  const thread = await readThreadRow(tx, threadID);

  if (thread === null) {
    throw new Error(`the cause names the thread ${threadID}, which nixie does not know`);
  }

  return thread;
}
