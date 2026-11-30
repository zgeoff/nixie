import type { Mailbox } from '../types';

// The text form that tables store for a mailbox. An own mailbox's key escapes `%` as `%25` and `:`
// as `%3A`, so that it holds no colon and parseMailboxKey reads it back as the same mailbox.
export function buildMailboxKey(mailbox: Mailbox): string {
  if (mailbox.kind === 'source') {
    return `source:${mailbox.sourceID}`;
  }

  if (mailbox.kind === 'own') {
    return mailbox.key.replaceAll('%', '%25').replaceAll(':', '%3A');
  }

  return `${mailbox.source}:${mailbox.connectionID}`;
}
