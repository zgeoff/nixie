import type { ReadTx } from '@heynixie/kernel';
import type { MailScope } from '../types.ts';
import { toMessageDigest } from './to-message-digest.ts';

// The thread of the newest mail that one of the Message-IDs names, a forgotten mail too, or null.
export async function readAnsweredThread(
  tx: Pick<ReadTx<MailScope>, 'db' | 'fingerprint'>,
  messageIDs: readonly string[],
): Promise<string | null> {
  if (messageIDs.length === 0) {
    return null;
  }

  const row = await tx.db
    .selectFrom('mail_mails')
    .select('thread_id')
    .where(
      'message_digest',
      'in',
      messageIDs.map((id) => toMessageDigest(tx, id)),
    )
    .orderBy('seq', 'desc')
    .limit(1)
    .executeTakeFirst();

  return row?.thread_id ?? null;
}
