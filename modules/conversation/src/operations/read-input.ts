import { invalid } from '@heynixie/kernel';
import { z } from 'zod';

const MAX_LIMIT = 500;
const LIMIT_ISSUE = `set limit to a whole number from 1 to ${MAX_LIMIT}`;

// Each page is oldest first. With no cursor, the first page of the conversation; with newest, the
// last page. Pass a page's last message ID as afterMessageID for the page after it, or its first as
// beforeMessageID for the page before it.
export const readInput = z.object(
  {
    afterMessageID: z
      .string({ error: 'set afterMessageID to the last message ID of the page before' })
      .min(1, { error: 'set afterMessageID to the last message ID of the page before' })
      .optional(),
    beforeMessageID: z
      .string({ error: 'set beforeMessageID to the first message ID of the page after' })
      .min(1, { error: 'set beforeMessageID to the first message ID of the page after' })
      .optional(),
    newest: z.literal(true, { error: 'set newest to true, or leave it out' }).optional(),
    messageID: z
      .string({ error: 'set messageID to an ID that conversation.post gave' })
      .min(1, { error: 'set messageID to an ID that conversation.post gave' })
      .optional(),
    forgotten: z.literal(true, { error: 'set forgotten to true, or leave it out' }).optional(),
    limit: z
      .int({ error: LIMIT_ISSUE })
      .min(1, { error: LIMIT_ISSUE })
      .max(MAX_LIMIT, { error: LIMIT_ISSUE })
      .optional(),
  },
  { error: 'send an object, empty or with afterMessageID and limit' },
);

export type ReadInput = z.infer<typeof readInput>;

export function findReadIssue(input: ReadInput) {
  const cursors = [
    input.afterMessageID,
    input.beforeMessageID,
    input.newest,
    input.messageID,
  ].filter((cursor) => cursor !== undefined);

  return cursors.length > 1
    ? invalid([], 'send at most one of afterMessageID, beforeMessageID, newest and messageID')
    : undefined;
}
