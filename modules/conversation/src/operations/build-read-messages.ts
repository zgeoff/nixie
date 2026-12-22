import { done } from '@heynixie/kernel';
import { z } from 'zod';
import { messageSchema } from '../messages/message-schema.ts';
import { readMessagePage } from '../messages/read-message-page.ts';
import type { ConversationKit } from '../types.ts';
import { findReadIssue, readInput } from './read-input.ts';

export function buildReadMessages(kit: ConversationKit, threadOnlySenders: readonly string[]) {
  return kit.operation({
    description:
      'Reads the conversation a page at a time, oldest first. Pass newest for the last page, then the first message ID of a page as beforeMessageID for the page before it.',
    input: readInput,
    output: z.array(messageSchema),
    check: findReadIssue,
    impact: () => ({ changesData: false, undoable: true, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Read the conversation', fields: [] }),
    apply: async (tx, input) => {
      const page = await readMessagePage(tx, input, threadOnlySenders);

      return done(page.map((entry) => entry.message));
    },
  });
}
