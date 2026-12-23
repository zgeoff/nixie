import type { ReadTx, SubjectRef } from '@heynixie/kernel';
import { THREAD_SUBJECT_TYPE } from '../constants.ts';
import { readThreadRow } from '../state/read-thread-row.ts';
import type { ThreadRow } from '../state/read-thread-row.ts';
import type { ThreadsScope } from '../types.ts';

// The last thread in the cause, which is the one that asks, or null when no thread does.
export async function readCallingThread(
  tx: ReadTx<ThreadsScope>,
  cause: readonly SubjectRef[],
): Promise<ThreadRow | null> {
  const caller = cause.findLast((subject) => subject.type === THREAD_SUBJECT_TYPE);

  if (caller === undefined) {
    return null;
  }

  const thread = await readThreadRow(tx, caller.id);

  if (thread === null) {
    throw new Error(`the cause names the thread ${caller.id}, which nixie does not know`);
  }

  return thread;
}
