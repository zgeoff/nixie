import type { ReadTx } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import type { ChatScope } from '../chat/types.ts';
import { CONVERSATION_THREAD_ID } from '../constants.ts';
import { ASSIGNMENT_SUBJECT } from './constants.ts';
import { readSubject } from './read-subject.ts';
import type { ThreadSummary } from './schema/summary-schema.ts';
import { readInboxRow } from './state/read-inbox-row.ts';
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

// A message alone starts nothing: a thread is at work once a turn of it has begun, and until then it
// waits, as for a slot to run in.
async function readState(
  tx: ReadTx<ChatScope>,
  parts: Pick<ThreadParts, 'chat'>,
  inboxes: readonly InboxRow[],
  openCheck: InboxRow | undefined,
): Promise<ThreadSummary['state']> {
  if (openCheck !== undefined) {
    const isHeld = await readIsHeld(tx, openCheck);

    const isAtWork = isHeld ? false : await readIsAtWork(tx, parts, openCheck);

    return isAtWork ? 'active' : 'waiting';
  }

  let isQueued = false;

  for (const inbox of inboxes.filter((each) => each.state === 'open')) {
    const isAtWork = await readIsAtWork(tx, parts, inbox);

    if (isAtWork) {
      return 'active';
    }

    const unread = await parts.chat.readWaiting(tx.wired, inbox.inbox_id);

    isQueued ||= unread > 0;
  }

  if (isQueued) {
    return 'waiting';
  }

  const ended = inboxes.findLast((inbox) => inbox.kind === 'check')?.state;

  return ended === undefined || ended === 'open' ? 'idle' : ended;
}

// Whether the check waits for you to answer a card, or for a reply.
async function readIsHeld(tx: ReadTx<ChatScope>, check: InboxRow): Promise<boolean> {
  const questions = await tx.readOpenQuestions({
    type: ASSIGNMENT_SUBJECT,
    id: check.assignment_id,
  });

  const wait = await tx.db
    .selectFrom('conversation_waits')
    .select('recipient_inbox_id')
    .where('waiter_inbox_id', '=', check.inbox_id)
    .limit(1)
    .executeTakeFirst();

  return questions.length > 0 || wait !== undefined;
}

async function readIsAtWork(
  tx: ReadTx<ChatScope>,
  parts: Pick<ThreadParts, 'chat'>,
  inbox: InboxRow,
): Promise<boolean> {
  const turn = await parts.chat.readTurnState(tx.wired, inbox.inbox_id);

  return turn === 'open' || turn === 'asking' || turn === 'summing-up';
}
