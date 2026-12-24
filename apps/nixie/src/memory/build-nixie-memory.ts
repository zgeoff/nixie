import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import type { WiredRead } from '@heynixie/kernel';
import { memory } from '@heynixie/memory';
import type { MemoryOptions } from '@heynixie/memory';
import { findAskingThread } from '@heynixie/threads';
import type { ThreadsService } from '@heynixie/threads';
import { z } from 'zod';

const MESSAGE_TYPE = 'threads.message';

export interface NixieMemoryNeeds extends Pick<
  MemoryOptions,
  'isOwner' | 'ownerName' | 'readThreadModel' | 'readTranscript'
> {
  readonly readRecord: ThreadsService['readRecord'];
}

// Memory as the standard distribution wires it. A message has no thread in its ID, so nixie looks for
// a cited one in the conversation and in the thread that asks.
export function buildNixieMemory(needs: NixieMemoryNeeds) {
  return memory({
    isOwner: needs.isOwner,
    ownerName: needs.ownerName,
    readThreadModel: needs.readThreadModel,
    readTranscript: needs.readTranscript,
    probeOwnMessage: async (wired, action, messageID) => {
      const threadID = findAskingThread(action.cause);

      const message = await readMessage(needs, wired, messageID, [
        CONVERSATION_THREAD_ID,
        ...(threadID === null ? [] : [threadID]),
      ]);

      return message !== null && isFromUser(message);
    },
    describeRecord: async (wired, action, subject) => {
      if (subject.type !== MESSAGE_TYPE) {
        return null;
      }

      // The card and the page are the user's, who may read the conversation. A task reads its own
      // thread alone.
      const asks = action === null || needs.isOwner(action.actor) ? null : action;
      const threadID = asks === null ? CONVERSATION_THREAD_ID : findAskingThread(asks.cause);

      const message =
        threadID === null ? null : await readMessage(needs, wired, subject.id, [threadID]);

      return message === null ? null : pickWords(message);
    },

    // No task has a grant for the assistant's own notes yet.
    readOwnNotesGrant: (_wired, threadID) => Promise.resolve(threadID === CONVERSATION_THREAD_ID),
  });
}

type Message = Awaited<ReturnType<ThreadsService['readRecord']>>[number];

async function readMessage(
  needs: NixieMemoryNeeds,
  wired: WiredRead,
  messageID: string,
  threadIDs: readonly string[],
): Promise<Message | null> {
  for (const threadID of new Set(threadIDs)) {
    const [message] = await needs.readRecord(wired, threadID, { messageID, limit: 1 });

    if (message !== undefined) {
      return message;
    }
  }

  return null;
}

function isFromUser(message: Message): boolean {
  return message.from.kind === 'user' || message.from.kind === 'heard';
}

const MAX_SHOWN_WORDS = 300;
const saidText = z.object({ text: z.string() });

// Only what the user or the assistant said, because what a feature delivered can hold a stranger's
// words.
function pickWords(message: Message): string | null {
  const parsed = saidText.safeParse(message.value);

  if (!parsed.success || (!isFromUser(message) && message.from.kind !== 'thread')) {
    return null;
  }

  const text = parsed.data.text.replaceAll(/\s+/gu, ' ').trim();

  return text.length > MAX_SHOWN_WORDS ? `${text.slice(0, MAX_SHOWN_WORDS).toWellFormed()}…` : text;
}
