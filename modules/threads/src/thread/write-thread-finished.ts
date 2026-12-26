import type { SubjectRef, WriteTx } from '@heynixie/kernel';
import { THREAD_KINDS, THREAD_SUBJECT_TYPE } from '../constants.ts';
import type { ThreadState, ThreadsScope } from '../types.ts';
import { readOwnThread } from './read-own-thread.ts';

export interface Finishing {
  // The feature that asks, which changes only the threads it opened.
  readonly feature: string;
  readonly threadID: string;
  readonly leave: ThreadState;
}

// Ends the thread's work and its run, and leaves the thread open or ended. A step still running
// keeps nothing more. It returns the run that ended, or null.
export async function writeThreadFinished(
  tx: WriteTx<ThreadsScope>,
  finishing: Finishing,
): Promise<SubjectRef | null> {
  const threadID = finishing.threadID;

  const thread = await readOwnThread(tx, finishing.feature, threadID);

  // Its late results and its questions have already gone to other threads.
  if (thread.state === 'ended') {
    if (finishing.leave === 'ended') {
      return null;
    }

    throw new Error(`the thread ${threadID} has ended, and stays ended`);
  }

  await tx.append({
    kind: THREAD_KINDS.finished,
    subject: { type: THREAD_SUBJECT_TYPE, id: threadID },
    clear: { state: finishing.leave },
  });

  return thread.run_type === null || thread.run_id === null
    ? null
    : { type: thread.run_type, id: thread.run_id };
}
