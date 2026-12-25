export { createMail } from './create-mail.ts';
export { MAIL_KINDS, MAIL_SUBJECT_TYPE, THREAD_SUBJECT_TYPE } from './constants.ts';
export { MAIL_MIGRATIONS } from './schema/mail-migrations.ts';
export type { ReceivedPayload } from './state/parse-mail-event.ts';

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
