import { done, refuse } from '@heynixie/kernel';
import { z } from 'zod';
import { CONVERSATION_THREAD_ID } from '../../constants.ts';
import { schemas } from '../../ordinary/schemas.ts';
import {
  describeThreadControlRefusal,
  threadControlRefusal,
} from '../schema/thread-control-refusal.ts';
import type { ChatKit } from '../types.ts';
import type { ChatThread } from './types.ts';

const inputSchema = z.strictObject({ threadID: schemas.threadIDInput });
const outputSchema = z.object({ kind: z.literal('started') });

// The fresh start and the line that shows it commit together. The line names no sender, because a
// press is no message from the user, and the quiet trigger counts from their last one.
export function buildChatStartFresh(kit: ChatKit, chat: ChatThread) {
  return kit.operation({
    description:
      'Starts a thread fresh: the next turn of each agent there has the memories and none of the messages before it. A tool call from before that ends later still brings its result. Every message stays, and nothing is erased.',
    input: inputSchema,
    output: outputSchema,
    refusal: threadControlRefusal,
    describeRefusal: describeThreadControlRefusal,
    impact: () => ({
      changesData: true,
      undoable: false,
      destinations: [],
      widensAccess: false,
    }),
    describe: () => ({ sentence: 'Start the conversation fresh', fields: [] }),
    apply: async (tx, input) => {
      const threadID = input.threadID;

      const hasThread = await chat.readHasThread(tx.wired, threadID);

      if (!hasThread) {
        return refuse({ kind: 'unknown-thread' } as const);
      }

      const inboxIDs = await chat.readTurnInboxIDs(tx.wired, threadID);

      // The history of a thread shows the line from the inbox of any of its agents, so one takes it.
      // The inbox a thread began with comes first, because its own record is all that some readers
      // read.
      const lineInboxID = inboxIDs.includes(threadID) ? threadID : inboxIDs[0];

      if (lineInboxID === undefined) {
        return refuse({ kind: 'agent-left' } as const);
      }

      if (threadID === CONVERSATION_THREAD_ID) {
        await chat.open(tx.wired);
      }

      for (const inboxID of inboxIDs) {
        await chat.startFresh(tx.wired, inboxID);
      }

      await chat.deliver(tx.wired, lineInboxID, 'startedFresh', {
        key: `started-fresh/${tx.newID()}`,
        value: {},

        wake: false,
      });

      return done({ kind: 'started' });
    },
  });
}
