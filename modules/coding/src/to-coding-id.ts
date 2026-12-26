import { field } from '@heynixie/kernel';
import { SESSION_SUBJECT_TYPE } from './constants.ts';
import type { CodingID } from './types.ts';

const codingID = field.id(SESSION_SUBJECT_TYPE);

export function toCodingID(sessionID: string): CodingID {
  return codingID.parse(sessionID);
}
