import type { WriteTx } from '@heynixie/kernel';
import { MESSAGE_SUBJECT_TYPE, THREAD_KINDS } from '../constants.ts';
import type { Said, ThreadsScope } from '../types.ts';

export interface Saying {
  readonly threadID: string;

  // The feature whose runner speaks.
  readonly sender: string;
  readonly said: Said;
}

// Keeps what a thread said as a message from itself, which no step reads as news.
export async function writeSaid(tx: WriteTx<ThreadsScope>, saying: Saying): Promise<string> {
  const message = tx.newSubject(MESSAGE_SUBJECT_TYPE);

  await tx.append({
    kind: THREAD_KINDS.said,
    subject: message,
    clear: { threadID: saying.threadID, sender: saying.sender },
    references: (saying.said.copies ?? []).map((target) => ({ role: 'copies', target })),
    payload: {
      value: { text: saying.said.text },
      ...(saying.said.isCutShort === true ? { isCutShort: true } : {}),
    },
  });

  return message.id;
}
