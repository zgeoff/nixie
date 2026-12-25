import { field } from '@heynixie/kernel';
import type { SubjectID } from '@heynixie/kernel';
import { MAIL_SUBJECT_TYPE } from '../constants.ts';

const mailID = field.id(MAIL_SUBJECT_TYPE);

// The kernel brands each ID that it makes, and a row read back holds the same ID as plain text.
export function toMailID(id: string): SubjectID<typeof MAIL_SUBJECT_TYPE> {
  return mailID.parse(id);
}
