import type { Mailbox } from '../types';

// The one text form that tables store for a mailbox: the key of an own mailbox, the source, a colon
// and the connection's ID, or `source:` and the text source's ID. An own mailbox's key has no
// colon, so that parseMailboxKey reads the key back as the same mailbox.
export function buildMailboxKey(mailbox: Mailbox): string {
  if (mailbox.kind === 'source') {
    return `source:${mailbox.sourceID}`;
  }

  if (mailbox.kind === 'own') {
    if (mailbox.key.includes(':')) {
      throw new Error(`the key of an own mailbox holds no colon: ${mailbox.key}`);
    }

    return mailbox.key;
  }

  return `${mailbox.source}:${mailbox.connectionID}`;
}
