import { toSentenceStart } from '@heynixie/agent';
import { done, refuse } from '@heynixie/kernel';
import { z } from 'zod';
import { CONVERSATION_THREAD_ID } from '../../constants.ts';
import { ORIGINAL_MEMBERSHIP_ID } from '../../thread/constants.ts';
import { readBoundAgentID } from '../../thread/read-bound-agent-id.ts';
import { UNAVAILABLE } from '../constants.ts';
import type { ChatKit, CreateConversationOptions } from '../types.ts';
import type { ChatThread } from './types.ts';

const inputSchema = z.strictObject({});
const outputSchema = z.object({ kind: z.literal('retrying') });
const retryRefusal = z.object({ kind: z.literal('unavailable') });

// Wakes the assistant after a turn that came to nothing, with no message of the user's. A turn that
// waits to try its model again tries at once.
export function buildChatRetry(
  kit: ChatKit,
  chat: ChatThread,
  options: Pick<CreateConversationOptions, 'ownerName' | 'readAgentID'>,
) {
  return kit.operation({
    description:
      'Tries again after a turn of the conversation failed, or while it waits to try again.',
    input: inputSchema,
    output: outputSchema,
    refusal: retryRefusal,
    describeRefusal: () => UNAVAILABLE,
    impact: () => ({ changesData: true, undoable: false, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Try the conversation again', fields: [] }),
    apply: async (tx) => {
      const agentID = await readBoundAgentID(tx, options, ORIGINAL_MEMBERSHIP_ID);

      if (agentID === null) {
        return refuse({ kind: 'unavailable' as const });
      }

      await chat.open(tx.wired);

      await chat.deliver(tx.wired, CONVERSATION_THREAD_ID, 'retried', {
        key: `retried/${tx.newID()}`,
        value: { ownerName: toSentenceStart(options.ownerName) },

        wake: true,
        from: { action: tx.action },
      });

      return done({ kind: 'retrying' });
    },
  });
}
