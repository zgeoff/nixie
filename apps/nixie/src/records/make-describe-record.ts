import type { ThreadToolUses, ToolUseQuery } from '@heynixie/agent';
import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import type { Actor, WiredRead } from '@heynixie/kernel';
import { MEMORY_ITEM_TYPE } from '@heynixie/memory';
import type { DescribeRecord } from '@heynixie/notebook';
import { findAskingThread } from '@heynixie/threads';
import type { ThreadsService } from '@heynixie/threads';
import { match } from 'ts-pattern';
import { formatMessageWords } from './format-message-words.ts';

export interface RecordNeeds {
  readonly isOwner: (actor: Pick<Actor, 'id'>) => boolean;
  readonly ownerName: string;
  readonly readRecord: ThreadsService['readRecord'];

  // The gist of a memory, or null when it is forgotten or the action may not recall it.
  readonly readMemoryGist: DescribeRecord;
  readonly readTaskName: (wired: WiredRead, threadID: string) => Promise<string | null>;
  readonly readToolUses: (wired: WiredRead, query: ToolUseQuery) => Promise<ThreadToolUses>;
  readonly readZone: (wired: WiredRead) => Promise<string>;
}

// The words that one feature shows for another's record. A caller that may recall memory sees any
// gist. Of messages, tool uses and threads, the user and a card see what the conversation holds, and
// a task sees its own thread alone.
export function makeDescribeRecord(needs: RecordNeeds): DescribeRecord {
  return (wired, action, subject) => {
    if (subject.type === MEMORY_ITEM_TYPE) {
      return needs.readMemoryGist(wired, action, subject);
    }

    const isForUser = action === null || needs.isOwner(action.actor);
    const threadID = isForUser ? CONVERSATION_THREAD_ID : findAskingThread(action.cause);

    if (threadID === null) {
      return Promise.resolve(null);
    }

    const asks = { isForUser, threadID };

    return match(subject.type)
      .with('threads.message', () => readMessageWords(needs, wired, asks, subject.id))
      .with('threads.thread', () => readThreadWords(needs, wired, asks, subject.id))
      .with('kernel.action', () => readActionWords(needs, wired, asks, subject.id))
      .otherwise(() => Promise.resolve(null));
  };
}

interface Asks {
  readonly isForUser: boolean;

  // the one thread it may read
  readonly threadID: string;
}

async function readMessageWords(
  needs: RecordNeeds,
  wired: WiredRead,
  asks: Asks,
  messageID: string,
): Promise<string | null> {
  const [message] = await needs.readRecord(wired, asks.threadID, { messageID, limit: 1 });

  if (message === undefined) {
    return null;
  }

  const zone = await needs.readZone(wired);

  return formatMessageWords(message, {
    zone,
    userWord: asks.isForUser ? 'you' : needs.ownerName,
    threadWord: asks.isForUser ? 'nixie' : 'you',
  });
}

function readThreadWords(
  needs: RecordNeeds,
  wired: WiredRead,
  asks: Asks,
  threadID: string,
): Promise<string | null> {
  if (threadID === CONVERSATION_THREAD_ID) {
    return Promise.resolve('the conversation');
  }

  const isSeen = asks.threadID === CONVERSATION_THREAD_ID || asks.threadID === threadID;

  return isSeen ? needs.readTaskName(wired, threadID) : Promise.resolve(null);
}

async function readActionWords(
  needs: RecordNeeds,
  wired: WiredRead,
  asks: Asks,
  actionID: string,
): Promise<string | null> {
  const used = await needs.readToolUses(wired, { threadID: asks.threadID, actionID, limit: 1 });

  const [call] = used.calls;

  return call === undefined ? null : `a ${call.name} result`;
}
