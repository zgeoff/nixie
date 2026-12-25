export { CHANGE_TRIES } from '../sends/constants.ts';
export const MESSAGE_SUBJECT_TYPE = 'google.message';
export const THREAD_SUBJECT_TYPE = 'google.thread';
export const DRAFT_SUBJECT_TYPE = 'google.draft';

// A wait that a thread set, as triggers_list shows it.
export const WAIT_SUBJECT_TYPE = 'threads.wait';

export const MAIL_KINDS = {
  queued: 'google.mail-queued',
  sent: 'google.mail-sent',
  polled: 'google.polled',
} as const;

export const DRAFT_EFFECT = 'google.mail-draft';
export const LABEL_EFFECT = 'google.mail-label';
export const SEND_EFFECT = 'google.mail-send';

// How long after your yes a mail may still go.
export const SEND_WITHIN_MS = 24 * 60 * 60_000;

// The most that a mail carries.
export const MOST_FILE_BYTES = 25 * 1024 * 1024;

// An attempt or a look that hears nothing for this long is given up on. The largest mail needs most of
// it.
export const CHANGE_LIMIT_MS = 60_000;

// How long Gmail has to show a mail that it took before nixie looks for it. A look that comes too soon
// asks you, and sends nothing again.
export const SETTLES_WITHIN_MS = 300_000;

// Past a try that Google failed, the wait after it and a whole attempt. The caller hears later how a
// mail ended that nixie had to look for.
export const CHANGE_WAIT_MS = 210_000;
