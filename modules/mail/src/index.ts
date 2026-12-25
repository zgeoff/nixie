export { createMail } from './create-mail.ts';
export { MAIL_KINDS, MAIL_SUBJECT_TYPE, MOST_LISTED, THREAD_SUBJECT_TYPE } from './constants.ts';
export { MAIL_MIGRATIONS } from './schema/mail-migrations.ts';
export type { QueuedPayload, ReceivedPayload } from './state/parse-mail-event.ts';
export { toMessageDigest } from './state/to-message-digest.ts';

export type {
  HostChanges,
  HostCursor,
  HostMail,
  LinkedText,
  MailHost,
  MailOptions,
  OutgoingMail,
  Outside,
  SentMail,
  TagLinks,
} from './types.ts';
