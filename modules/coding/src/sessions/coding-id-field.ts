import { field } from '@heynixie/kernel';
import { SESSION_SUBJECT_TYPE } from '../constants.ts';

export const codingIDField = field
  .id(SESSION_SUBJECT_TYPE)
  .describe('The session, as coding_start or coding_list gives it.');
