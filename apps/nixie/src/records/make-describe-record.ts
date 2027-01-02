import type { ThreadToolUses, ToolUseQuery } from '@heynixie/agent';
import type { createConversation } from '@heynixie/conversation';
import type { ActionID, Actor, WiredRead, createKernelPorts } from '@heynixie/kernel';
import { MEMORY_ITEM_TYPE } from '@heynixie/memory';
import type { DescribeRecord } from '@heynixie/notebook';
import { findAskingThread } from '@heynixie/threads';
import type { ThreadsService } from '@heynixie/threads';
import { toTagged } from '@zgeoff/std';
import { match } from 'ts-pattern';
import type { ReadCallParent } from '../types.ts';
import { formatMessageWords } from './format-message-words.ts';
import type { MessageSender } from './format-message-words.ts';

export interface RecordNeeds {
  readonly isOwner: (actor: Pick<Actor, 'id'>) => boolean;
  readonly ownerName: string;
  readonly readRecord: ThreadsService['readRecord'];
  readonly readRecordedMessage: ThreadsService['readRecordedMessage'];
  readonly readActionWork: ReturnType<typeof createKernelPorts>['readActionWork'];
  readonly readCallParent: ReadCallParent;
  readonly readOrdinary: () => ReturnType<typeof createConversation>['ordinary'];

  // The gist of a memory, or null when it is forgotten or the action may not recall it.
  readonly readMemoryGist: DescribeRecord;
  readonly readToolUses: (wired: WiredRead, query: ToolUseQuery) => Promise<ThreadToolUses>;
  readonly readZone: (wired: WiredRead) => Promise<string>;
}

// The words that one feature shows for another's record, by a caller that may recall memory. The
// user gets them from the record's own thread, and an agent from the thread it acts in: a message it
// wrote or got, and the title of a thread it takes part in now.
export function makeDescribeRecord(needs: RecordNeeds): DescribeRecord {
  return async (wired, action, subject) => {
    if (subject.type === MEMORY_ITEM_TYPE) {
      return needs.readMemoryGist(wired, action, subject);
    }

    const isForUser = action === null || needs.isOwner(action.actor);
    const askingID = action === null ? null : findAskingThread(action.cause);

    if (!isForUser && askingID === null) {
      return null;
    }

    const threadID = isForUser
      ? await readRecordThread(needs, wired, subject.type, subject.id)
      : askingID;

    if (subject.type === 'threads.thread') {
      return readTitle(needs, wired, {
        subjectID: subject.id,
        askingID: isForUser ? null : askingID,
      });
    }

    if (threadID === null) {
      return null;
    }

    const asks = { isForUser, threadID };

    return match(subject.type)
      .with('threads.message', () => readMessageWords(needs, wired, asks, subject.id))
      .with('conversation.message', () => readPublishedWords(needs, wired, asks, subject.id))
      .with('kernel.action', () => readActionWords(needs, wired, asks, subject.id))
      .otherwise(() => Promise.resolve(null));
  };
}

// The inbox or thread that holds a record, or null for a record that none does.
function readRecordThread(
  needs: RecordNeeds,
  wired: WiredRead,
  type: string,
  id: string,
): Promise<string | null> {
  return match(type)
    .with('threads.message', async () => {
      const message = await needs.readRecordedMessage(wired, id);

      return message?.threadID ?? null;
    })
    .with('conversation.message', async () => {
      const message = await needs.readOrdinary()?.readInspectionMessage(wired, id);

      return message?.threadID ?? null;
    })
    .with('kernel.action', async () => {
      const work = await needs.readActionWork(wired, toTagged<ActionID>(id));

      return work === null ? null : findAskingThread(work.cause);
    })
    .otherwise(() => Promise.resolve(null));
}

interface TitleAsk {
  // of the inbox or call that the record names
  readonly subjectID: string;

  // the thread that an agent asks from, or null for the user
  readonly askingID: string | null;
}

// The title of the thread that the record names. A call shows that of the thread it came from.
async function readTitle(
  needs: RecordNeeds,
  wired: WiredRead,
  ask: TitleAsk,
): Promise<string | null> {
  const ordinary = needs.readOrdinary();

  if (ordinary === undefined) {
    return null;
  }

  const threadID = await readInboxThread(needs, wired, ask.subjectID);

  if (threadID === null) {
    return null;
  }

  if (ask.askingID !== null) {
    const call = await needs.readCallParent(wired, ask.askingID);
    const reader = await ordinary.readParticipation(wired, call?.agentInboxID ?? ask.askingID);
    const participants = await ordinary.readParticipants(wired, threadID);

    if (!participants.some((one) => one.agentID === reader?.agentID)) {
      return null;
    }
  }

  return ordinary.readThreadTitle(wired, threadID);
}

async function readInboxThread(
  needs: RecordNeeds,
  wired: WiredRead,
  inboxID: string,
): Promise<string | null> {
  const call = await needs.readCallParent(wired, inboxID);

  if (call !== null) {
    return call.threadID;
  }

  const participant = await needs.readOrdinary()?.readParticipation(wired, inboxID, 'historical');

  return participant?.threadID ?? null;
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

  const reader = asks.isForUser ? null : await ordinary?.readParticipation(wired, asks.threadID);

  if (!message) {
    return null;
  }

  const author = message.author;

  const isReaders =
    author.kind === 'agent' &&
    author.agentID === reader?.agentID &&
    message.threadID === reader?.threadID;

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

type AuthorKind = 'user' | 'agent' | 'feature';

function pickSender(author: AuthorKind): MessageSender {
  return match(author)
    .with('user', (): MessageSender => ({ kind: 'user' }))
    .with('agent', (): MessageSender => ({ kind: 'thread' }))
    .with('feature', (): MessageSender => ({ kind: 'feature' }))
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
