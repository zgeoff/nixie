import type { WriteTx } from '@heynixie/kernel';
import { MESSAGE_SUBJECT_TYPE, THREAD_KINDS } from '../constants.ts';
import type { Text, ThreadsScope } from '../types.ts';

export interface Saying {
  readonly threadID: string;

  // The feature whose runner speaks.
  readonly sender: string;
  readonly said: Text;
}

// Keeps what a thread said as a message from itself, which no step reads as news.
export async function writeSaid(tx: WriteTx<ThreadsScope>, saying: Saying): Promise<void> {
  await tx.append({
    kind: THREAD_KINDS.said,
    subject: tx.newSubject(MESSAGE_SUBJECT_TYPE),
    clear: { threadID: saying.threadID, sender: saying.sender },
    payload: { value: { text: saying.said.text, files: [...saying.said.files] } },
  });
}
