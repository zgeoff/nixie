import { readMailboxIDs } from '../jmap/read-mailbox-ids.ts';
import type { JMAPAccount } from '../types.ts';
import { readByMessageID } from './read-by-message-id.ts';
import { readIsSubmitted } from './read-is-submitted.ts';

// The mail with this Message-ID that Fastmail took for delivery, or null. One that was not filed as sent
// lies in the drafts, and went all the same.
export async function readSentMail(
  account: JMAPAccount,
  messageID: string,
): Promise<{ readonly hostID: string } | null> {
  const [sentID = '', draftsID = ''] = await readMailboxIDs(account, ['sent', 'drafts']);
  const sent = await readByMessageID(account, sentID, messageID);

  if (sent !== null) {
    return { hostID: sent };
  }

  const draft = await readByMessageID(account, draftsID, messageID);

  if (draft === null) {
    return null;
  }

  const isSubmitted = await readIsSubmitted(account, draft);

  return isSubmitted ? { hostID: draft } : null;
}
