import type { ReadTx } from '@heynixie/kernel';
import type { MailRow, MailScope } from '../types.ts';

// The newest mail of a thread that still has its words, or undefined when the thread is unknown or every
// mail in it was forgotten.
export function readNewestInThread(
  tx: Pick<ReadTx<MailScope>, 'db'>,
  threadID: string,
): Promise<MailRow | undefined> {
  return tx.db
    .selectFrom('mail_mails')
    .selectAll()
    .where('thread_id', '=', threadID)
    .where('event_id', 'is not', null)
    .orderBy('seq', 'desc')
    .limit(1)
    .executeTakeFirst();
}
