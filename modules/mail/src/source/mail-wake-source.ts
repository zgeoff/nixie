import type { Mailbox } from '@heynixie/triggers/source';
import type { WakeMailSource } from '@heynixie/triggers/wake';

// The assistant's own mailbox: its entry in the core's list of own mailboxes, and the mailbox that
// its wake rules and arrivals name.
export const mailWakeSource: WakeMailSource = { source: 'mail', key: 'mail' };
export const mailMailbox: Mailbox = { kind: 'own', key: mailWakeSource.key };
