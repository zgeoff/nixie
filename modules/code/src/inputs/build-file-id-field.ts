import { meaning } from '@heynixie/kernel';
import { FILE_SUBJECT_TYPE } from '../constants.ts';

// A file that a code run wrote. The model sees its short ID, and the surface turns it back into the
// file's ID before the input is parsed.
export function buildFileIDField(description: string) {
  return meaning.id(FILE_SUBJECT_TYPE).describe(description);
}
