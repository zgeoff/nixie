import { field } from '@heynixie/kernel';
import type { SubjectID } from '@heynixie/kernel';
import { THREAD_SUBJECT_TYPE } from '../constants.ts';

const threadID = field.id(THREAD_SUBJECT_TYPE);

// Brands an ID that a row held as plain text.
export function toThreadID(id: string): SubjectID<typeof THREAD_SUBJECT_TYPE> {
  return threadID.parse(id);
}
