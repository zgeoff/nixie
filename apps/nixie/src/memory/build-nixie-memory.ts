import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import type { ActionOrigin, WiredRead } from '@heynixie/kernel';
import { memory } from '@heynixie/memory';
import type { MemoryOptions } from '@heynixie/memory';
import { findAskingThread } from '@heynixie/threads';
import type { RecordedMessage, ThreadsService } from '@heynixie/threads';
import { z } from 'zod';
import type { NixieMemorySettings } from '../start/types.ts';
import { isFromUser } from './is-from-user.ts';
import { probeOwnTurn } from './probe-own-turn.ts';
import type { OwnTurnReads } from './probe-own-turn.ts';

const MESSAGE_TYPE = 'threads.message';
const ACTION_TYPE = 'kernel.action';

export interface NixieMemoryNeeds
  extends
    Pick<MemoryOptions, 'isOwner' | 'ownerName' | 'readThreadModel' | 'readTranscript'>,
    OwnTurnReads {
  readonly readRecord: ThreadsService['readRecord'];
  readonly settings: NixieMemorySettings;
}

// Memory as the standard distribution wires it. A message has no thread in its ID, so nixie looks for
// a cited one in the conversation and in the thread that asks.
export function buildNixieMemory(needs: NixieMemoryNeeds) {
  return memory({
    ...needs.settings,
    isOwner: needs.isOwner,
    ownerName: needs.ownerName,
    readThreadModel: needs.readThreadModel,
    readTranscript: needs.readTranscript,
    probeOwnMessage: async (wired, action, messageID) => {
      const message = await readMessage(needs, wired, messageID, listNearThreads(action));

      return message !== null && isFromUser(message);
    },
    probeOwnTurn: (wired, action) => probeOwnTurn(needs, wired, action),
    describeRecord: async (wired, action, subject) => {
      if (subject.type === ACTION_TYPE) {
        return describeAction(needs, wired, subject.id, listNearThreads(action));
      }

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

async function readMessage(
  needs: NixieMemoryNeeds,
  wired: WiredRead,
  messageID: string,
  threadIDs: readonly string[],
): Promise<RecordedMessage | null> {
  for (const threadID of threadIDs) {
    const [message] = await needs.readRecord(wired, threadID, { messageID, limit: 1 });

    if (message !== undefined) {
      return message;
    }
  }

  return null;
}

// The conversation, and the thread that asks when it is another one.
function listNearThreads(action: Pick<ActionOrigin, 'cause'> | null): readonly string[] {
  const threadID = action === null ? null : findAskingThread(action.cause);

  return [...new Set([CONVERSATION_THREAD_ID, ...(threadID === null ? [] : [threadID])])];
}

// The tool that ran an action, such as "a web_fetch result", or null when neither thread holds it.
async function describeAction(
  needs: NixieMemoryNeeds,
  wired: WiredRead,
  actionID: string,
  threadIDs: readonly string[],
): Promise<string | null> {
  for (const threadID of threadIDs) {
    const uses = await needs.readToolUses(wired, { threadID, actionID, limit: 1 });

    const [call] = uses.calls;

    if (call !== undefined) {
      return `${/^[aeiou]/u.test(call.name) ? 'an' : 'a'} ${call.name} result`;
    }
  }

  return null;
}

const MAX_SHOWN_WORDS = 300;
const saidText = z.object({ text: z.string() });

// Only what the user or the assistant said, because what a feature delivered can hold a stranger's
// words.
function pickWords(message: RecordedMessage): string | null {
  const parsed = saidText.safeParse(message.value);

  if (!parsed.success || (!isFromUser(message) && message.from.kind !== 'thread')) {
    return null;
  }

  const text = parsed.data.text.replaceAll(/\s+/gu, ' ').trim();

  return text.length > MAX_SHOWN_WORDS ? `${text.slice(0, MAX_SHOWN_WORDS).toWellFormed()}…` : text;
}
