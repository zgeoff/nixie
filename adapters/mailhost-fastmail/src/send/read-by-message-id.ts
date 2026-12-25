import { JMAP_SCHEMAS } from '../jmap/jmap-schemas.ts';
import type { JMAPAccount } from '../types.ts';

const PAGE = 50;

// The mail of a mailbox with exactly this Message-ID, or null. The header filter also finds a mail whose
// header only holds the text, so each hit is checked.
export async function readByMessageID(
  account: JMAPAccount,
  mailboxID: string,
  messageID: string,
): Promise<string | null> {
  let position = 0;

  while (true) {
    const page = await account.call(
      'Email/query',
      {
        filter: { inMailbox: mailboxID, header: ['Message-ID', `<${messageID}>`] },
        position,
        limit: PAGE,
      },
      JMAP_SCHEMAS.found,
    );

    if (page.ids.length === 0) {
      return null;
    }

    const emails = await account.call(
      'Email/get',
      { ids: page.ids, properties: ['id', 'messageId'] },
      JMAP_SCHEMAS.emailNames,
    );

    const exact = emails.list.find((email) => email.messageId?.includes(messageID) === true);

    if (exact !== undefined) {
      return exact.id;
    }

    position += page.ids.length;
  }
}
