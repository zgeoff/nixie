import type { JMAPClient } from './build-jmap-client';
import { JMAPError } from './jmap-error';
import { jmapSchemas } from './jmap-schemas';

export type Role = 'inbox' | 'drafts' | 'sent';

export interface Account {
  readonly readMailboxID: (role: Role) => Promise<string>;

  // the addresses of the account's identities, lowered
  readonly readIdentityAddresses: () => Promise<readonly string[]>;
  readonly readIdentityID: (address: string) => Promise<string>;
}

// What the adapter reads of one Fastmail account besides mail: its mailboxes by role, which it keeps
// once read, and its sending identities.
export function buildAccount(client: JMAPClient): Account {
  const mailboxIDs = new Map<Role, string>();

  const readIdentities = async () => {
    const identities = await client.call('Identity/get', { ids: null }, jmapSchemas.identityGet);

    return identities.list;
  };

  return {
    readMailboxID: async (role) => {
      const known = mailboxIDs.get(role);

      if (known !== undefined) {
        return known;
      }

      const mailboxes = await client.call('Mailbox/get', { ids: null }, jmapSchemas.mailboxGet);

      for (const mailbox of mailboxes.list) {
        if (mailbox.role === 'inbox' || mailbox.role === 'drafts' || mailbox.role === 'sent') {
          mailboxIDs.set(mailbox.role, mailbox.id);
        }
      }

      const found = mailboxIDs.get(role);

      if (found === undefined) {
        throw new JMAPError(`the Fastmail account has no ${role} mailbox`);
      }

      return found;
    },
    readIdentityAddresses: async () => {
      const identities = await readIdentities();

      return identities.map((identity) => identity.email.toLowerCase());
    },
    readIdentityID: async (address) => {
      const identities = await readIdentities();

      const own = identities.find(
        (identity) => identity.email.toLowerCase() === address.toLowerCase(),
      );

      if (own === undefined) {
        throw new JMAPError('the Fastmail account has no identity for the assistant address');
      }

      return own.id;
    },
  };
}
