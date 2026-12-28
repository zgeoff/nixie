import type { ReadTx } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import type { ChatScope } from '../chat/types.ts';
import { CONVERSATION_THREAD_ID } from '../constants.ts';
import { ASSIGNMENT_SUBJECT } from './constants.ts';
import type { ThreadSummary } from './schema/summary-schema.ts';
import { readInboxRow } from './state/read-inbox-row.ts';
import { readMessageText } from './state/read-message-text.ts';
import { readPublications } from './state/read-publications.ts';
import { readThreadInboxes } from './state/read-thread-inboxes.ts';
import type { Caller, InboxRow, ThreadParts, ThreadRow } from './types.ts';

// What a list and a page of a thread tell of it, within what the caller may read.
export async function readThreadSummary(
  tx: ReadTx<ChatScope>,
  parts: Pick<ThreadParts, 'chat'>,
  caller: Caller,
  thread: ThreadRow,
): Promise<ThreadSummary> {
  const threadID = thread.thread_id;

  const inboxes = await readThreadInboxes(tx, threadID);

  const check = inboxes.findLast((inbox) => inbox.kind === 'check');
  const openCheck = check?.state === 'open' ? check : undefined;
  const startID = openCheck?.start_message_id ?? null;
  const replyID = check?.state === 'finished' ? check.reply_message_id : null;
  const isReadable = replyID === null ? false : await readIsReadable(tx, caller, threadID, replyID);
  const origin = caller.kind === 'user' ? await readOrigin(tx, thread) : null;

  return {
    threadID,
    subject: await readSubject(tx, parts, threadID),
    state: await readState(tx, parts, inboxes, openCheck),
    ...(startID === null ? {} : { startMessageID: startID }),
    ...(replyID !== null && isReadable ? { messageID: replyID } : {}),
    ...(origin === null ? {} : { origin }),
  };
}

function readIsReadable(
  tx: ReadTx<ChatScope>,
  caller: Caller,
  threadID: string,
  messageID: string,
): Promise<boolean> {
  return match(caller)
    .returnType<Promise<boolean>>()
    .with({ kind: 'user' }, () => Promise.resolve(true))
    .with({ kind: 'inbox' }, async (asking) => {
      const found = await readPublications(tx, {
        threadID,
        messageID,
        membershipID: asking.inbox.membershipID,
        limit: 1,
      });

      return found.length > 0;
    })
    .with({ kind: 'other' }, { kind: 'unbound' }, () => Promise.resolve(false))
    .exhaustive();
}

async function readOrigin(
  tx: ReadTx<ChatScope>,
  thread: ThreadRow,
): Promise<NonNullable<ThreadSummary['origin']> | null> {
  const creator = thread.creator_inbox_id;
  const messageID = thread.origin_message_id;

  if (creator === null || messageID === null) {
    return null;
  }

  if (creator === CONVERSATION_THREAD_ID) {
    return { threadID: creator, messageID };
  }

  const row = await readInboxRow(tx, creator);

  return row === undefined ? null : { threadID: row.thread_id, messageID };
}

const MAX_SUBJECT = 80;

// The first line of the first message, which is empty once that is forgotten.
async function readSubject(
  tx: ReadTx<ChatScope>,
  parts: Pick<ThreadParts, 'chat'>,
  threadID: string,
): Promise<string> {
  const [first] = await readPublications(tx, { threadID, isOldestFirst: true, limit: 1 });

  if (first === undefined) {
    return '';
  }

  const text = await readMessageText(tx, parts, first.inbox_id, first.message_id);

  const [line = ''] = (text ?? '').trim().split('\n');

  return [...line].slice(0, MAX_SUBJECT).join('');
}

async function readState(
  tx: ReadTx<ChatScope>,
  parts: Pick<ThreadParts, 'chat'>,
  inboxes: readonly InboxRow[],
  openCheck: InboxRow | undefined,
): Promise<ThreadSummary['state']> {
  if (openCheck !== undefined) {
    const questions = await tx.readOpenQuestions({
      type: ASSIGNMENT_SUBJECT,
      id: openCheck.assignment_id,
    });

    const wait = await tx.db
      .selectFrom('conversation_waits')
      .select('recipient_inbox_id')
      .where('waiter_inbox_id', '=', openCheck.inbox_id)
      .limit(1)
      .executeTakeFirst();

    return questions.length > 0 || wait !== undefined ? 'waiting' : 'active';
  }

  for (const inbox of inboxes.filter((each) => each.state === 'open')) {
    const turn = await parts.chat.readTurnState(tx.wired, inbox.inbox_id);
    const unread = await parts.chat.readWaiting(tx.wired, inbox.inbox_id);

    if (unread > 0 || turn === 'open' || turn === 'asking' || turn === 'summing-up') {
      return 'active';
    }
  }

  const ended = inboxes.findLast((inbox) => inbox.kind === 'check')?.state;

  return ended === undefined || ended === 'open' ? 'idle' : ended;
}
