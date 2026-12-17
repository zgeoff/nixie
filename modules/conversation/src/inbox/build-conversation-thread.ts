import type { Received, Thread } from '@heynixie/agent';
import type { UntypedCapability, WiredPort, WiredReadPort } from '@heynixie/kernel';
import { ASSISTANT_SENDER, CONVERSATION_THREAD_ID, MESSAGE_SUBJECT_TYPE } from '../constants.ts';
import type { PageEntry, PageQuery } from '../messages/read-message-page.ts';
import type { ReceivedItem, ThreadOptions } from '../types.ts';
import { toThreadMessage } from './to-thread-message.ts';

interface ThreadPorts {
  readonly receive: WiredPort<[sender: string, item: ReceivedItem], Received>;
  readonly readPage: WiredReadPort<
    [query: PageQuery, leftOutSenders: readonly string[]],
    PageEntry[]
  >;
}

// The conversation as the loop's thread. Reads run in the loop's own transaction through a read
// port, so a poll is never an action and the policy never sees it. Replies arrive as the assistant
// sender, in the loop's transaction.
export function buildConversationThread(
  capability: UntypedCapability,
  ports: ThreadPorts,
  options: ThreadOptions,
): Thread {
  const messageTypes = options.messageTypes ?? {};
  const ownerOnlySenders = options.ownerOnlySenders ?? [];

  return {
    threadID: CONVERSATION_THREAD_ID,
    capability,
    receiptType: MESSAGE_SUBJECT_TYPE,
    deliver: (wired, reply) =>
      ports.receive(wired, ASSISTANT_SENDER, { key: reply.key, text: reply.text }),
    ...(options.system === undefined ? {} : { system: options.system }),
    ...(options.canEndSilently === undefined ? {} : { canEndSilently: options.canEndSilently }),
    ...(options.idleWake === undefined ? {} : { idleWake: options.idleWake }),
    read: async (wired, afterMessageID, limit) => {
      const query = afterMessageID === null ? { limit } : { afterMessageID, limit };

      const page = await ports.readPage(wired, query, ownerOnlySenders);

      return {
        kind: 'messages',
        messages: page.map((entry) => toThreadMessage(entry, capability.actor.id, messageTypes)),
      };
    },
  };
}
