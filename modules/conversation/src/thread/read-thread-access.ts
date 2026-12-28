import type { ReadTx } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import type { ChatScope } from '../chat/types.ts';
import { CONVERSATION_THREAD_ID } from '../constants.ts';
import { ORIGINAL_MEMBERSHIP_ID } from './constants.ts';
import { readMembershipID } from './state/read-membership-id.ts';
import { readThreadRow } from './state/read-thread-row.ts';
import type { Caller, CallerInbox, ThreadAccess } from './types.ts';

const NONE: ThreadAccess = { isReadable: false, isWritable: false };
const BOTH: ThreadAccess = { isReadable: true, isWritable: true };

// A missing thread and one the caller may not reach give the same answer.
export function readThreadAccess(
  tx: ReadTx<ChatScope>,
  caller: Caller,
  threadID: string,
): Promise<ThreadAccess> {
  return match(caller)
    .returnType<Promise<ThreadAccess>>()
    .with({ kind: 'user' }, async () => {
      if (threadID === CONVERSATION_THREAD_ID) {
        return BOTH;
      }

      const thread = await readThreadRow(tx, threadID);

      return thread === undefined ? NONE : BOTH;
    })
    .with({ kind: 'inbox' }, (asking) => readAgentAccess(tx, asking.inbox, threadID))
    .with({ kind: 'other' }, { kind: 'unbound' }, () => Promise.resolve(NONE))
    .exhaustive();
}

async function readAgentAccess(
  tx: ReadTx<ChatScope>,
  inbox: CallerInbox,
  threadID: string,
): Promise<ThreadAccess> {
  if (threadID === CONVERSATION_THREAD_ID) {
    const isOwn = inbox.membershipID === ORIGINAL_MEMBERSHIP_ID;

    const isCaller = await readIsStartedFrom(tx, inbox.threadID, threadID);

    return { isReadable: isOwn, isWritable: isOwn || isCaller };
  }

  const thread = await readThreadRow(tx, threadID);

  if (thread === undefined) {
    return NONE;
  }

  if (inbox.threadID === threadID) {
    return BOTH;
  }

  if (inbox.isBlind) {
    return { isReadable: false, isWritable: await readIsStartedFrom(tx, inbox.threadID, threadID) };
  }

  const creator =
    thread.creator_inbox_id === null ? null : await readMembershipID(tx, thread.creator_inbox_id);

  const isReader = await tx.db
    .selectFrom('conversation_readers')
    .select('message_id')
    .where('thread_id', '=', threadID)
    .where('membership_id', '=', inbox.membershipID)
    .limit(1)
    .executeTakeFirst();

  const isReadable = creator === inbox.membershipID || isReader !== undefined;
  const isCaller = isReadable ? true : await readIsStartedFrom(tx, inbox.threadID, threadID);

  return { isReadable, isWritable: isCaller };
}

// Whether the first thread was started from an inbox of the second.
async function readIsStartedFrom(
  tx: ReadTx<ChatScope>,
  threadID: string,
  fromThreadID: string,
): Promise<boolean> {
  const thread = await readThreadRow(tx, threadID);

  const creator = thread?.creator_inbox_id ?? null;

  if (creator === null) {
    return false;
  }

  if (creator === CONVERSATION_THREAD_ID) {
    return fromThreadID === CONVERSATION_THREAD_ID;
  }

  const row = await tx.db
    .selectFrom('conversation_inboxes')
    .select('thread_id')
    .where('inbox_id', '=', creator)
    .executeTakeFirst();

  return row?.thread_id === fromThreadID;
}
