import type { WriteTx } from '@heynixie/kernel';
import { MESSAGE_SUBJECT_TYPE } from '../constants.ts';
import { SUBJECT_LIST } from '../state/thread-schemas.ts';
import { readOwnThread } from '../thread/read-own-thread.ts';
import type { ThreadsScope } from '../types.ts';
import type { ForgottenMessage } from './types.ts';

export interface MessageForgetting {
  // The feature that asks, which forgets only on the threads it opened.
  readonly feature: string;
  readonly threadID: string;
  readonly messageID: string;
}

// Erases one message of the thread, with every copy of it, and keeps its row, so the thread still
// knows that it came.
export async function writeMessageForgotten(
  tx: WriteTx<ThreadsScope>,
  forgetting: MessageForgetting,
): Promise<ForgottenMessage> {
  await readOwnThread(tx, forgetting.feature, forgetting.threadID);

  const row = await tx.db
    .selectFrom('threads_messages')
    .select(['sender', 'copies', 'is_forgotten'])
    .where('message_id', '=', forgetting.messageID)
    .where('thread_id', '=', forgetting.threadID)
    .executeTakeFirst();

  if (row === undefined) {
    return { kind: 'not-found' };
  }

  if (row.is_forgotten === 1) {
    return { kind: 'already-forgotten' };
  }

  const erased = await tx.forget({ type: MESSAGE_SUBJECT_TYPE, id: forgetting.messageID });

  return {
    kind: 'forgotten',
    sender: row.sender,
    copies: SUBJECT_LIST.parse(JSON.parse(row.copies)),
    ...(erased.mayLeaveQuotes === true ? { mayLeaveQuotes: true } : {}),
  };
}
