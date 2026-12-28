import { done } from '@heynixie/kernel';
import type { RecordQuery } from '@heynixie/threads';
import { z } from 'zod';
import { readCaller } from '../../thread/read-caller.ts';
import { readLegacyPage } from '../../thread/read-legacy-page.ts';
import type { ThreadParts } from '../../thread/types.ts';
import { messageSchema } from '../schema/message-schema.ts';
import { findReadIssue, readInput } from '../schema/read-input.ts';
import type { ReadInput } from '../schema/read-input.ts';
import type { ChatKit } from '../types.ts';

export function buildChatRead(kit: ChatKit, threads: ThreadParts) {
  return kit.operation({
    description:
      'Reads the conversation a page at a time, oldest first. Pass newest for the last page, then the first message ID of a page as beforeMessageID for the page before it.',
    input: readInput,
    output: z.array(messageSchema),
    check: findReadIssue,
    impact: () => ({ changesData: false, undoable: true, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Read the conversation', fields: [] }),
    apply: async (tx, input) => {
      const caller = await readCaller(tx, threads.options, {
        actorID: tx.action.actor.id,
        cause: tx.action.cause,
      });

      const page = await readLegacyPage(tx, threads, caller, toRecordQuery(input));

      return done(page);
    },
  });
}

const DEFAULT_LIMIT = 100;

function toRecordQuery(input: ReadInput): RecordQuery {
  return {
    ...(input.afterMessageID === undefined ? {} : { after: input.afterMessageID }),
    ...(input.beforeMessageID === undefined ? {} : { before: input.beforeMessageID }),
    ...(input.newest === undefined ? {} : { isNewest: input.newest }),
    ...(input.messageID === undefined ? {} : { messageID: input.messageID }),
    ...(input.forgotten === undefined ? {} : { isForgotten: input.forgotten }),
    limit: input.limit ?? DEFAULT_LIMIT,
  };
}
