import { done } from '@heynixie/kernel';
import { z } from 'zod';
import { CONVERSATION_THREAD_ID } from '../../constants.ts';
import type { ChatKit } from '../types.ts';
import type { ChatThread } from './types.ts';

const inputSchema = z.strictObject({});
const outputSchema = z.object({ kind: z.literal('started') });

// The fresh start and the line that shows it commit together. The line names no sender, because a
// press is no message from the user, and the quiet trigger counts from their last one.
export function buildChatStartFresh(kit: ChatKit, chat: ChatThread) {
  return kit.operation({
    description:
      'Starts the conversation fresh: the next turn has the memories and none of the messages before it. A tool call from before that ends later still brings its result. Every message stays, and nothing is erased.',
    input: inputSchema,
    output: outputSchema,
    impact: () => ({ changesData: true, undoable: false, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Start the conversation fresh', fields: [] }),
    apply: async (tx) => {
      await chat.open(tx.wired);
      await chat.startFresh(tx.wired);

      await chat.deliver(tx.wired, CONVERSATION_THREAD_ID, 'startedFresh', {
        key: `started-fresh/${tx.newID()}`,
        value: {},
        copies: [],
        wake: false,
      });

      return done({ kind: 'started' });
    },
  });
}
