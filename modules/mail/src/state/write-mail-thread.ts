import type { WriteTx } from '@heynixie/kernel';
import { MAIL_KINDS, THREAD_SUBJECT_TYPE } from '../constants.ts';
import type { MailScope } from '../types.ts';

// The thread that a mail joins, or one that starts here when it joins none. The event of a new thread
// gives it the short ID that the assistant reads.
export async function writeMailThread(
  tx: WriteTx<MailScope>,
  joinedID: string | null,
): Promise<string> {
  if (joinedID !== null) {
    return joinedID;
  }

  const thread = tx.newSubject(THREAD_SUBJECT_TYPE);

  await tx.append({ kind: MAIL_KINDS.threadStarted, subject: thread });

  return thread.id;
}
