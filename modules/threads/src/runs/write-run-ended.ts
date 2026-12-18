import type { WriteTx } from '@heynixie/kernel';
import { THREAD_KINDS, THREAD_SUBJECT_TYPE } from '../constants.ts';
import { writeDelivery } from '../messages/write-delivery.ts';
import type { DeliveryRules } from '../messages/write-delivery.ts';
import type { ThreadState, ThreadsScope } from '../types.ts';

// Ends the thread's run, if it has one, and leaves the thread open, resting or ended. Ending the
// thread tells each thread that still waits for its answer.
export async function writeRunEnded(
  tx: WriteTx<ThreadsScope>,
  deliveryRules: DeliveryRules,
  threadID: string,
  leave: ThreadState,
): Promise<void> {
  await tx.append({
    kind: THREAD_KINDS.runEnded,
    subject: { type: THREAD_SUBJECT_TYPE, id: threadID },
    clear: { state: leave },
  });

  if (leave !== 'ended') {
    return;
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
    await writeDelivery(tx, deliveryRules, {
      threadID: question.from_id,
      sender: 'threads',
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
}
