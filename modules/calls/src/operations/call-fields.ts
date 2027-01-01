import { field } from '@heynixie/kernel';
import { z } from 'zod';
import { CALL_SUBJECT_TYPE } from '../constants.ts';

const callID = field.id(CALL_SUBJECT_TYPE).describe('The ID of the call.');

export const CALL_FIELDS = {
  callID,

  // A random ID that a tab keeps in memory.
  tabID: z.string().min(8).max(100),
  openedCall: z.object({ callID, threadID: z.string(), parentThreadID: z.string() }),
} as const;
