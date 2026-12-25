import type { ReadTx } from '@heynixie/kernel';
import { readHasMailbox } from '../state/read-mailbox.ts';
import type { MailScope } from '../types.ts';

// Whether there is any mail to read: a mailbox that takes some, or a mail that is kept from one that was
// connected.
export async function readHasMail(tx: Pick<ReadTx<MailScope>, 'db'>): Promise<boolean> {
  const hasMailbox = await readHasMailbox(tx);

  if (hasMailbox) {
    return true;
  }

  const row = await tx.db
    .selectFrom('mail_mails')
    .select('mail_id')
    .where('event_id', 'is not', null)
    .limit(1)
    .executeTakeFirst();

  return row !== undefined;
}
