import type { WriteTx } from '@heynixie/kernel';
import { MESSAGE_SUBJECT_TYPE } from '../constants.ts';
import { SUBJECT_LIST } from '../state/thread-schemas.ts';
import type { ForgottenMessage, ThreadsScope } from '../types.ts';

export async function writeMessageForgotten(
  tx: WriteTx<ThreadsScope>,
  threadID: string,
  messageID: string,
): Promise<ForgottenMessage> {
  const row = await tx.db
    .selectFrom('threads_messages')
    .select(['sender', 'copies', 'is_forgotten'])
    .where('message_id', '=', messageID)
    .where('thread_id', '=', threadID)
    .executeTakeFirst();

  if (row === undefined) {
    return { kind: 'not-found' };
  }

  if (row.is_forgotten === 1) {
    return { kind: 'already-forgotten' };
  }

  await tx.forget({ type: MESSAGE_SUBJECT_TYPE, id: messageID });

  return {
    kind: 'forgotten',
    sender: row.sender,
    copies: SUBJECT_LIST.parse(JSON.parse(row.copies)),
  };
}
