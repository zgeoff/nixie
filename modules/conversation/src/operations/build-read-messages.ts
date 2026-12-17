import { done } from '@heynixie/kernel';
import { z } from 'zod';
import { messageSchema } from '../messages/message-schema.ts';
import { readMessagePage } from '../messages/read-message-page.ts';
import type { ConversationKit } from '../types.ts';

const MAX_LIMIT = 500;
const LIMIT_ISSUE = `set limit to a whole number from 1 to ${MAX_LIMIT}`;

// Each page is oldest first. With no cursor, the first page of the conversation; with newest, the
// last page. Pass a page's last message ID as afterMessageID for the page after it, or its first as
// beforeMessageID for the page before it.
const readInput = z.object(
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

export function buildReadMessages(kit: ConversationKit, threadOnlySenders: readonly string[]) {
  return kit.operation({
    description:
      'Reads the conversation a page at a time, oldest first. Pass newest for the last page, then the first message ID of a page as beforeMessageID for the page before it.',
    input: readInput,
    output: z.array(messageSchema),
    check: (input) => {
      const cursors = [
        input.afterMessageID,
        input.beforeMessageID,
        input.newest,
        input.messageID,
      ].filter((cursor) => cursor !== undefined);

      return cursors.length > 1
        ? [
            {
              path: [],
              message: 'send at most one of afterMessageID, beforeMessageID, newest and messageID',
            },
          ]
        : [];
    },
    impact: () => ({ changesData: false, undoable: true, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Read the conversation', fields: [] }),
    apply: async (tx, input) => {
      const page = await readMessagePage(tx, input, threadOnlySenders);

      return done(page.map((entry) => entry.message));
    },
  });
}

export type ReadInput = z.infer<typeof readInput>;
