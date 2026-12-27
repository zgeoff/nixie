import type { WriteTx } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { MESSAGE_SUBJECT_TYPE, THREAD_KINDS } from '../constants.ts';
import type { Said, ThreadsScope } from '../types.ts';
import { replyKey } from './reserve-reply.ts';
import type { ReservedReply } from './reserve-reply.ts';

export interface Saying {
  readonly reservation: ReservedReply | undefined;
  readonly threadID: string;

  // The feature whose runner speaks.
  readonly sender: string;
  readonly said: Said;
}

// Keeps what a thread said as a message from itself, which no step reads as news.
export async function writeSaid(tx: WriteTx<ThreadsScope>, saying: Saying): Promise<string> {
  const reserved = saying.reservation?.[replyKey];

  if (reserved === undefined) {
    return appendSaid(tx, saying, tx.newSubject(MESSAGE_SUBJECT_TYPE));
  }

  invariant(reserved.threadID === saying.threadID, 'the reply belongs to a different thread');
  invariant(!reserved.writing, 'the reply is already being saved');

  reserved.writing = true;

  try {
    // A rollback leaves the ID available for a retry. A second append in the same transaction
    // would leave two events even though the projection keeps just one row.
    invariant(
      (await tx.readSubjectState(reserved.message)) === 'unknown',
      'the reply was already saved',
    );

    return await appendSaid(tx, saying, reserved.message);
  } finally {
    reserved.writing = false;
  }
}

async function appendSaid(
  tx: WriteTx<ThreadsScope>,
  saying: Saying,
  message: ReservedReply[typeof replyKey]['message'],
): Promise<string> {
  await tx.append({
    kind: THREAD_KINDS.said,
    subject: message,
    clear: { threadID: saying.threadID, sender: saying.sender },
    copies: saying.said.copies ?? [],
    payload: {
      value: { text: saying.said.text },
      ...(saying.said.isCutShort === true ? { isCutShort: true } : {}),
    },
  });

  return message.id;
}
