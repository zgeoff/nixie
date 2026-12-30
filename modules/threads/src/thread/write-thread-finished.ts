import type { SubjectRef, WriteTx } from '@heynixie/kernel';
import { THREAD_KINDS, THREAD_SUBJECT_TYPE } from '../constants.ts';
import type { ThreadsScope } from '../types.ts';
import { readOwnThread } from './read-own-thread.ts';

export interface Finishing {
  // The feature that asks, which changes only the threads it opened.
  readonly feature: string;
  readonly threadID: string;
}

// Ends the thread and its run. A step still running keeps nothing more. It returns the run that
// ended, or null.
export async function writeThreadFinished(
  tx: WriteTx<ThreadsScope>,
  finishing: Finishing,
): Promise<SubjectRef | null> {
  const threadID = finishing.threadID;

  const thread = await readOwnThread(tx, finishing.feature, threadID);

  // Its late results and its questions have already gone to other threads.
  if (thread.state === 'ended') {
    return null;
  }

  await tx.append({
    kind: THREAD_KINDS.finished,
    subject: { type: THREAD_SUBJECT_TYPE, id: threadID },
    clear: { state: 'ended' },
  });

  return thread.run_type === null || thread.run_id === null
    ? null
    : { type: thread.run_type, id: thread.run_id };
}
