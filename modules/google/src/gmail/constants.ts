export const MESSAGE_SUBJECT_TYPE = 'google.message';
export const THREAD_SUBJECT_TYPE = 'google.thread';
export const DRAFT_SUBJECT_TYPE = 'google.draft';

export const MAIL_KINDS = {
  queued: 'google.mail-queued',
  sent: 'google.mail-sent',
  polled: 'google.polled',
} as const;

export const SEND_EFFECT = 'google.mail-send';

// The most that a mail carries.
export const MOST_FILE_BYTES = 25 * 1024 * 1024;
