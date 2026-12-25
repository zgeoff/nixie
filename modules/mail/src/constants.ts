import type { Impact } from '@heynixie/kernel';

export const MAIL_SUBJECT_TYPE = 'mail.mail';
export const THREAD_SUBJECT_TYPE = 'mail.thread';
export const MAILBOX_SUBJECT_TYPE = 'mail.mailbox';

// A wait of the threads service, whose ID a send gives back.
export const WAIT_SUBJECT_TYPE = 'threads.wait';

export const MAILBOX_KINDS = {
  connected: 'mail.connected',
  disconnected: 'mail.disconnected',
  originFound: 'mail.origin-found',
  cursorMoved: 'mail.cursor-moved',
} as const;

export const MAIL_KINDS = {
  // the first mail of a thread, which gives the thread its short ID
  threadStarted: 'mail.thread-started',
  received: 'mail.received',
  queued: 'mail.queued',
  sent: 'mail.sent',
  failed: 'mail.failed',
  opened: 'mail.opened',
} as const;

// A mail lists this many addresses and attachments, and says how many it had.
export const MOST_LISTED = 50;

// The rules know a mail and a reply by this one effect.
export const SEND_EFFECT = 'mail.send';

// The hold on a mailbox that you disconnected.
export const DISCONNECTED_HOLD = 'disconnected';

export const READS_MAIL: Impact = {
  changesData: false,
  undoable: true,
  destinations: [],
  widensAccess: false,
};
