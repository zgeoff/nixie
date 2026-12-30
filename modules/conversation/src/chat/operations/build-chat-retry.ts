import { toSentenceStart } from '@heynixie/agent';
import { done, refuse } from '@heynixie/kernel';
import { z } from 'zod';
import { CONVERSATION_THREAD_ID } from '../../constants.ts';
import { AGENT_LEFT_TEXT, agentLeftRefusal } from '../schema/agent-left-refusal.ts';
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
    refusal: agentLeftRefusal,
    describeRefusal: () => AGENT_LEFT_TEXT,
    impact: () => ({ changesData: true, undoable: false, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Try the conversation again', fields: [] }),
    apply: async (tx) => {
      const inboxIDs = await chat.readTurnInboxIDs(tx.wired);

      const inboxID = pickRetryInboxID(inboxIDs);

      if (inboxID === null) {
        return refuse({ kind: 'agent-left' } as const);
      }

      await chat.open(tx.wired);

      await chat.deliver(tx.wired, inboxID, 'retried', {
        key: `retried/${tx.newID()}`,
        value: { ownerName: toSentenceStart(options.ownerName) },

        wake: true,
        from: { action: tx.action },
      });

      return done({ kind: 'retrying' });
    },
  });
}

// The agent that the conversation began with, or the one agent left after it.
function pickRetryInboxID(inboxIDs: readonly string[]): string | null {
  if (inboxIDs.includes(CONVERSATION_THREAD_ID)) {
    return CONVERSATION_THREAD_ID;
  }

  const [only] = inboxIDs;

  return only !== undefined && inboxIDs.length === 1 ? only : null;
}
