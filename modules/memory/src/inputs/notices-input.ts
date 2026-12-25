import { z } from 'zod';
import { DEFAULT_NOTICE_LIMIT, MAX_ID_LENGTH, MAX_NOTICE_LIMIT } from '../constants.ts';

export const noticesInput = z.strictObject({
  threadID: z
    .string()
    .min(1)
    .max(MAX_ID_LENGTH)
    .optional()
    .describe('The thread whose changes to list. Leave it out for the changes of every thread.'),
  limit: z
    .int()
    .min(1)
    .max(MAX_NOTICE_LIMIT, { error: `set limit to a whole number from 1 to ${MAX_NOTICE_LIMIT}` })
    .optional()
    .describe(
      `The most notices to return, newest first. Leave it out for ${DEFAULT_NOTICE_LIMIT}.`,
    ),
});

export type NoticesInput = z.infer<typeof noticesInput>;

export const undoInput = z.strictObject({
  notice: z.string().min(1).max(MAX_ID_LENGTH).describe('The noticeID that memory.notices showed.'),
});

export type UndoInput = z.infer<typeof undoInput>;
