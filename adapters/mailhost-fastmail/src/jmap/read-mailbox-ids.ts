import type { JMAPAccount } from '../types.ts';
import { JMAPError } from './jmap-error.ts';
import { JMAP_SCHEMAS } from './jmap-schemas.ts';

type Role = 'inbox' | 'drafts' | 'sent';

// The IDs of the mailboxes with these roles, in order.
export async function readMailboxIDs(
  account: JMAPAccount,
  roles: readonly Role[],
): Promise<readonly string[]> {
  const mailboxes = await account.call(
    'Mailbox/get',
    { ids: null, properties: ['id', 'role'] },
    JMAP_SCHEMAS.mailboxes,
  );

  return roles.map((role) => {
    const found = mailboxes.list.find((mailbox) => mailbox.role === role);

    if (found === undefined) {
      throw new JMAPError(`the Fastmail account has no ${role} mailbox`);
    }

    return found.id;
  });
}
