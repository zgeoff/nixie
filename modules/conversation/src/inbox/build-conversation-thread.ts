import type { Received, Thread, ThreadMessage } from '@heynixie/agent';
import type { UntypedCapability, WiredPort, WiredRead, WiredReadPort } from '@heynixie/kernel';
import { ASSISTANT_SENDER, CONVERSATION_THREAD_ID, MESSAGE_SUBJECT_TYPE } from '../constants.ts';
import type { PageEntry, PageQuery } from '../messages/read-message-page.ts';
import type { ReceivedItem, ThreadFile, ThreadOptions } from '../types.ts';
import { pickFileText } from './pick-file-text.ts';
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

      const messages: ThreadMessage[] = [];

      for (const entry of page) {
        const message = toThreadMessage(entry, capability.actor.id, messageTypes);

        const read = await readWithFiles(wired, entry, message, options.readFile);

        messages.push(read);
      }

      return { kind: 'messages', messages };
    },
  };
}

// The model reads none of a message's files when the distribution reads no file.
async function readWithFiles(
  wired: WiredRead,
  entry: PageEntry,
  message: ThreadMessage,
  readFile: ThreadOptions['readFile'],
): Promise<ThreadMessage> {
  const held = entry.message;

  if (readFile === undefined || held.state !== 'present' || !('files' in held)) {
    return message;
  }

  const files: (ThreadFile | null)[] = [];

  for (const fileID of held.files ?? []) {
    const file = await readFile(wired, fileID);

    files.push(file);
  }

  return { ...message, text: pickFileText(held.text, files) };
}
