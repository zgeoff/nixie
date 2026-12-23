import type { WriteTx } from '@heynixie/kernel';
import { MESSAGE_SUBJECT_TYPE, THREAD_KINDS } from '../constants.ts';
import type { Heard, ThreadsScope } from '../types.ts';

export interface Hearing {
  readonly threadID: string;

  // The feature whose runner heard it.
  readonly sender: string;
  readonly heard: Heard;
}

// Keeps what a runner heard the user say as a message the thread has already read.
export async function writeHeardWords(
  tx: WriteTx<ThreadsScope>,
  hearing: Hearing,
): Promise<string> {
  const message = tx.newSubject(MESSAGE_SUBJECT_TYPE);

  await tx.append({
    kind: THREAD_KINDS.heard,
    subject: message,
    clear: { threadID: hearing.threadID, sender: hearing.sender },
    references: (hearing.heard.copies ?? []).map((target) => ({ role: 'copies', target })),
    payload: { value: { text: hearing.heard.text } },
  });

  return message.id;
}
