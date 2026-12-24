import type { SubjectID } from '@heynixie/kernel';
import type { PLACE_SUBJECT_TYPE } from '../constants.ts';

// The kernel brands each subject ID it mints; a row read back holds the same ID as plain text.
export function toPlaceID(id: string): SubjectID<typeof PLACE_SUBJECT_TYPE> {
  if (!isPlaceID(id)) {
    throw new Error('a place ID is never empty');
  }

  return id;
}

function isPlaceID(id: string): id is SubjectID<typeof PLACE_SUBJECT_TYPE> {
  return id !== '';
}
