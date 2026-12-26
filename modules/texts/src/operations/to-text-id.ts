import { field } from '@heynixie/kernel';
import type { SubjectID } from '@heynixie/kernel';
import { TEXT_SUBJECT_TYPE } from '../constants.ts';

const textID = field.id(TEXT_SUBJECT_TYPE);

// The kernel brands each ID that it makes; a row read back holds the same ID as plain text.
export function toTextID(id: string): SubjectID<typeof TEXT_SUBJECT_TYPE> {
  return textID.parse(id);
}
