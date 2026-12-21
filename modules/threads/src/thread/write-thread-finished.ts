import type { SubjectRef, WriteTx } from '@heynixie/kernel';
import { THREADS_SERVICE, THREAD_KINDS, THREAD_SUBJECT_TYPE } from '../constants.ts';
import { writeDelivery } from '../messages/write-delivery.ts';
import type { DeliveryFacts } from '../messages/write-delivery.ts';
import type { ThreadState, ThreadsScope } from '../types.ts';
import { readOwnThread } from './read-own-thread.ts';

export interface Finishing {
  // The feature that asks, which changes only the threads it opened.
  readonly feature: string;
  readonly threadID: string;
  readonly leave: ThreadState;
}

// Ends the thread's work and its run, and leaves the thread open, resting or ended. A step still
// running keeps nothing more. Ending the thread tells each thread that still waits for its answer.
// It returns the run that ended, or null.
export async function writeThreadFinished(
  tx: WriteTx<ThreadsScope>,
  facts: DeliveryFacts,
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

  const run =
    thread.run_type === null || thread.run_id === null
      ? null
      : { type: thread.run_type, id: thread.run_id };

  if (finishing.leave !== 'ended') {
    return run;
  }

  const questions = await tx.db
    .selectFrom('threads_messages')
    .select(['message_id', 'from_id'])
    .where('thread_id', '=', threadID)
    .where('from_kind', '=', 'thread')
    .where('asks', '=', 1)
    .where('is_answered', '=', 0)
    .execute();

  for (const question of questions) {
    await writeDelivery(tx, facts, {
      threadID: question.from_id,
      sender: THREADS_SERVICE,
      type: 'threads.unanswered',
      delivery: {
        key: `unanswered:${question.message_id}`,
        value: { asked: question.message_id },
        copies: [],
        wake: true,
        answers: question.message_id,
      },
    });
  }

  return run;
}
