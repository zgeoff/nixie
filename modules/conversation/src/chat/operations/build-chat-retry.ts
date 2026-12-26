import { toSentenceStart } from '@heynixie/agent';
import { done } from '@heynixie/kernel';
import { z } from 'zod';
import { CONVERSATION_THREAD_ID } from '../../constants.ts';
import type { ChatKit, CreateConversationOptions } from '../types.ts';
import type { ChatThread } from './types.ts';

const inputSchema = z.strictObject({});
const outputSchema = z.object({ kind: z.literal('retrying') });

// Wakes the assistant after a turn that came to nothing, with no message of the user's. A turn that
// waits to try its model again tries at once.
export function buildChatRetry(
  kit: ChatKit,
  chat: ChatThread,
  options: Pick<CreateConversationOptions, 'ownerName'>,
) {
  return kit.operation({
    description:
      'Tries again after a turn of the conversation failed, or while it waits to try again.',
    input: inputSchema,
    output: outputSchema,
    impact: () => ({ changesData: true, undoable: false, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Try the conversation again', fields: [] }),
    apply: async (tx) => {
      await chat.open(tx.wired);

      await chat.deliver(tx.wired, CONVERSATION_THREAD_ID, 'retried', {
        key: `retried/${tx.newID()}`,
        value: { ownerName: toSentenceStart(options.ownerName) },
        copies: [],
        wake: true,
        from: { action: tx.action },
      });

      return done({ kind: 'retrying' });
    },
  });
}
