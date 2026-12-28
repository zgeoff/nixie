import { done, refuse } from '@heynixie/kernel';
import type { ReadTx } from '@heynixie/kernel';
import type { RecordedMessage } from '@heynixie/threads';
import { match } from 'ts-pattern';
import type { ConversationMessage } from '../../chat/schema/message-schema.ts';
import type { ChatKit, ChatScope } from '../../chat/types.ts';
import { CONVERSATION_THREAD_ID } from '../../constants.ts';
import { ASSIGNMENT_SUBJECT, CHAT_NAME } from '../constants.ts';
import { pickPageItems } from '../pick-page-items.ts';
import { readCaller } from '../read-caller.ts';
import { readHistoryMessage } from '../read-history-message.ts';
import { readThreadAccess } from '../read-thread-access.ts';
import { readThreadSummary } from '../read-thread-summary.ts';
import { historyInput } from '../schema/history-input.ts';
import { historyOutput } from '../schema/history-output.ts';
import type { HistoryPage } from '../schema/history-page.ts';
import { notFoundRefusal } from '../schema/not-found-refusal.ts';
import { readPublications } from '../state/read-publications.ts';
import { readThreadInboxes } from '../state/read-thread-inboxes.ts';
import { readThreadRow } from '../state/read-thread-row.ts';
import type { Caller, PublicationRow, ThreadParts } from '../types.ts';

const DESCRIPTION = [
  'Reads the messages of a thread that you may see, oldest first, newest page first.',
  'Use messageID to read one message whole. A finished check can have no final reply.',
].join(' ');

export function buildThreadHistory(kit: ChatKit, parts: ThreadParts) {
  return kit.operation({
    description: DESCRIPTION,
    toolName: 'threads_read',
    input: historyInput,
    output: historyOutput,
    refusal: notFoundRefusal,
    describeRefusal: () => 'There is no thread with that ID, or no such message in it.',
    impact: () => ({ changesData: false, undoable: true, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Read a thread', fields: [] }),
    apply: async (tx, asked) => {
      const caller = await readCaller(tx, parts.options, {
        actorID: tx.action.actor.id,
        cause: tx.action.cause,
      });

      const threadID = asked.threadID;

      const access = await readThreadAccess(tx, caller, threadID);

      if (!access.isReadable) {
        return refuse({ kind: 'not-found' as const });
      }

      if (asked.messageID !== undefined) {
        const found = await readOne(tx, parts, caller, { threadID, messageID: asked.messageID });

        return found === null ? refuse({ kind: 'not-found' as const }) : done(found);
      }

      const page = await readPage(tx, parts, caller, { threadID, cursor: asked.cursor });

      return page === null ? refuse({ kind: 'not-found' as const }) : done(page);
    },
  });
}

interface MessageAsk {
  readonly threadID: string;
  readonly messageID: string;
}

async function readOne(
  tx: ReadTx<ChatScope>,
  parts: ThreadParts,
  caller: Caller,
  asked: MessageAsk,
): Promise<{ readonly messageID: string; readonly text: string } | null> {
  const membershipID = pickMembershipID(caller);

  const [publication] = await readPublications(tx, {
    threadID: asked.threadID,
    messageID: asked.messageID,
    ...(membershipID === null ? {} : { membershipID }),
    limit: 1,
  });

  if (publication === undefined && asked.threadID !== CONVERSATION_THREAD_ID) {
    return null;
  }

  const query = { messageID: asked.messageID, limit: 1 };

  const [message] =
    publication === undefined
      ? await parts.main.readMessages(tx.wired, query)
      : await parts.chat.readRecord(tx.wired, publication.inbox_id, query);

  if (message === undefined) {
    return null;
  }

  const shown = await readHistoryMessage(tx, parts, message, asked.threadID);

  return 'text' in shown ? { messageID: shown.messageID, text: shown.text } : null;
}

function pickMembershipID(caller: Caller): string | null {
  return caller.kind === 'inbox' ? caller.inbox.membershipID : null;
}

interface PageQuery {
  readonly threadID: string;
  readonly cursor: string | undefined;
}

function readPage(
  tx: ReadTx<ChatScope>,
  parts: ThreadParts,
  caller: Caller,
  asked: PageQuery,
): Promise<HistoryPage | null> {
  const beforeSeq = asked.cursor === undefined ? null : Number(asked.cursor);

  if (beforeSeq !== null && !Number.isSafeInteger(beforeSeq)) {
    return Promise.resolve(null);
  }

  return match(asked.threadID)
    .with(CONVERSATION_THREAD_ID, () => readMainPage(tx, parts, caller, beforeSeq))
    .otherwise((threadID) => readOtherPage(tx, parts, caller, { threadID, beforeSeq }));
}

const PAGE = 50;

interface MainItem {
  readonly seq: number;
  readonly message: RecordedMessage | null;
  readonly report: PublicationRow | null;
}

// The main chat's page is its record, with the private reports that are the user's alone set among
// its messages.
async function readMainPage(
  tx: ReadTx<ChatScope>,
  parts: ThreadParts,
  caller: Caller,
  beforeSeq: number | null,
): Promise<HistoryPage> {
  // One more than a page from each shows that another follows.
  const records = await parts.main.readMessages(tx.wired, {
    isNewest: true,
    ...(beforeSeq === null ? {} : { toSeq: beforeSeq - 1 }),
    limit: PAGE + 1,
  });

  const reports =
    caller.kind === 'user'
      ? await readPublications(tx, {
          threadID: CONVERSATION_THREAD_ID,
          ...(beforeSeq === null ? {} : { beforeSeq }),
          limit: PAGE + 1,
        })
      : [];

  const merged = pickPageItems<MainItem>(
    records.map((message) => ({ seq: message.seq, message, report: null })),
    reports.map((report) => ({ seq: report.seq, message: null, report })),
    { limit: PAGE + 1, isFromEnd: true },
  );

  const picked = merged.slice(-PAGE);

  const own = await Promise.all(
    picked.flatMap((item) =>
      item.message === null ? [] : [readPlacedMessage(tx, parts, item.message)],
    ),
  );

  const published = await readPublished(
    tx,
    parts,
    picked.flatMap((item) => (item.report === null ? [] : [item.report])),
  );

  const items = [...own, ...published].toSorted((first, second) => first.seq - second.seq);
  const [oldest] = picked;

  return {
    threadID: CONVERSATION_THREAD_ID,
    subject: CHAT_NAME,
    state: 'idle',
    items: items.map((item) => item.shown),
    next: merged.length > PAGE && oldest !== undefined ? String(oldest.seq) : null,
  };
}

interface Placed {
  readonly seq: number;
  readonly shown: ConversationMessage;
}

async function readPlacedMessage(
  tx: ReadTx<ChatScope>,
  parts: ThreadParts,
  message: RecordedMessage,
): Promise<Placed> {
  const shown = await readHistoryMessage(tx, parts, message, CONVERSATION_THREAD_ID);

  return { seq: message.seq, shown };
}

async function readPublished(
  tx: ReadTx<ChatScope>,
  parts: ThreadParts,
  publications: readonly PublicationRow[],
): Promise<readonly Placed[]> {
  const items = await Promise.all(
    publications.map(async (publication): Promise<readonly Placed[]> => {
      const [message] = await parts.chat.readRecord(tx.wired, publication.inbox_id, {
        messageID: publication.message_id,
        limit: 1,
      });

      if (message === undefined) {
        return [];
      }

      const shown = await readHistoryMessage(tx, parts, message, publication.thread_id);

      return [{ seq: publication.seq, shown }];
    }),
  );

  return items.flat();
}

interface ThreadPageAsk {
  readonly threadID: string;
  readonly beforeSeq: number | null;
}

async function readOtherPage(
  tx: ReadTx<ChatScope>,
  parts: ThreadParts,
  caller: Caller,
  asked: ThreadPageAsk,
): Promise<HistoryPage | null> {
  const thread = await readThreadRow(tx, asked.threadID);

  if (thread === undefined) {
    return null;
  }

  const membershipID = pickMembershipID(caller);

  const found = await readPublications(tx, {
    threadID: asked.threadID,
    ...(membershipID === null ? {} : { membershipID }),
    ...(asked.beforeSeq === null ? {} : { beforeSeq: asked.beforeSeq }),
    limit: PAGE + 1,
  });

  const page = found.slice(0, PAGE);
  const oldest = page.at(-1);

  const items = await readPublished(tx, parts, page.toReversed());
  const summary = await readThreadSummary(tx, parts, caller, thread);

  const questionIDs = caller.kind === 'user' ? await readQuestionIDs(tx, asked.threadID) : null;

  return {
    ...summary,
    ...(questionIDs === null ? {} : { questionIDs }),
    items: items.map((item) => item.shown),
    next: found.length > PAGE && oldest !== undefined ? String(oldest.seq) : null,
  };
}

async function readQuestionIDs(tx: ReadTx<ChatScope>, threadID: string): Promise<string[]> {
  const inboxes = await readThreadInboxes(tx, threadID);

  const questions = await Promise.all(
    inboxes.map((inbox) =>
      tx.readOpenQuestions({ type: ASSIGNMENT_SUBJECT, id: inbox.assignment_id }),
    ),
  );

  return questions.flat().map((question) => question.id);
}
