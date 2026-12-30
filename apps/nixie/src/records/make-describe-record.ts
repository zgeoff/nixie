import type { ThreadToolUses, ToolUseQuery } from '@heynixie/agent';
import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import type { createConversation } from '@heynixie/conversation';
import type { Actor, WiredRead } from '@heynixie/kernel';
import { MEMORY_ITEM_TYPE } from '@heynixie/memory';
import type { DescribeRecord } from '@heynixie/notebook';
import { findAskingThread } from '@heynixie/threads';
import type { ThreadsService } from '@heynixie/threads';
import { match } from 'ts-pattern';
import { formatMessageWords } from './format-message-words.ts';
import type { MessageSender } from './format-message-words.ts';

export interface RecordNeeds {
  readonly isOwner: (actor: Pick<Actor, 'id'>) => boolean;
  readonly ownerName: string;
  readonly readRecord: ThreadsService['readRecord'];
  readonly readOrdinary: () => ReturnType<typeof createConversation>['ordinary'];

  // The gist of a memory, or null when it is forgotten or the action may not recall it.
  readonly readMemoryGist: DescribeRecord;
  readonly readToolUses: (wired: WiredRead, query: ToolUseQuery) => Promise<ThreadToolUses>;
  readonly readZone: (wired: WiredRead) => Promise<string>;
}

// The words that one feature shows for another's record. A caller that may recall memory sees any
// gist. For an inbox's messages and for tools, look in the acting thread or in the conversation for
// the user. The user sees a message that any thread published, and an agent one that it wrote or got.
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
      .with('conversation.message', () => readPublishedWords(needs, wired, asks, subject.id))
      .with('threads.thread', () => {
        const name = subject.id === CONVERSATION_THREAD_ID ? 'the conversation' : null;

        return Promise.resolve(name);
      })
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

async function readPublishedWords(
  needs: RecordNeeds,
  wired: WiredRead,
  asks: Asks,
  messageID: string,
): Promise<string | null> {
  const ordinary = needs.readOrdinary();

  const message = await ordinary?.readInspectionMessage(wired, messageID);
  const reader = await ordinary?.readParticipation(wired, asks.threadID);

  if (!message) {
    return null;
  }

  const author = message.author;

  const isReaders =
    author.kind === 'agent' &&
    author.agentID === reader?.agentID &&
    message.threadID === reader.threadID;

  // An agent that joined later reads an earlier message only once it is shared.
  const received =
    asks.isForUser || isReaders
      ? message
      : await ordinary?.readMessage(wired, { inboxID: asks.threadID, messageID });

  if (!received) {
    return null;
  }

  const from = pickSender(author.kind);
  const agentWord = isReaders ? 'you' : 'another agent';

  const zone = await needs.readZone(wired);

  return formatMessageWords(
    { from, atMs: received.atMs, value: received.words },
    {
      zone,
      userWord: asks.isForUser ? 'you' : needs.ownerName,
      threadWord: asks.isForUser ? 'nixie' : agentWord,
    },
  );
}

type AuthorKind = 'user' | 'agent' | 'reminder' | 'feature';

function pickSender(author: AuthorKind): MessageSender {
  return match(author)
    .with('user', (): MessageSender => ({ kind: 'user' }))
    .with('agent', (): MessageSender => ({ kind: 'thread' }))
    .with('reminder', 'feature', (): MessageSender => ({ kind: 'feature' }))
    .exhaustive();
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
