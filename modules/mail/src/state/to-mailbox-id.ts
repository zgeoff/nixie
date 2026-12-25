import { field } from '@heynixie/kernel';
import type { SubjectID } from '@heynixie/kernel';
import { MAILBOX_SUBJECT_TYPE } from '../constants.ts';

const mailboxID = field.id(MAILBOX_SUBJECT_TYPE);

// Brands an ID that a row held as plain text.
export function toMailboxID(id: string): SubjectID<typeof MAILBOX_SUBJECT_TYPE> {
  return mailboxID.parse(id);
}
