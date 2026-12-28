import type { ReadTx } from '@heynixie/kernel';
import { findAskingThread } from '@heynixie/threads';
import type { ChatScope, CreateConversationOptions } from '../chat/types.ts';
import { CONVERSATION_THREAD_ID } from '../constants.ts';
import { INBOX_PREFIX, ORIGINAL_MEMBERSHIP_ID } from './constants.ts';
import { readBoundAgentID } from './read-bound-agent-id.ts';
import { readInboxRow } from './state/read-inbox-row.ts';
import type { Caller, ConversationCaller } from './types.ts';

// An action under a thread is that thread's agent's, whoever's ID it carries. Work that an inbox
// delegated, such as a task of its own, keeps that inbox's scope.
export async function readCaller(
  tx: ReadTx<ChatScope>,
  options: Pick<CreateConversationOptions, 'userIDs' | 'readAgentID'>,
  caller: ConversationCaller,
): Promise<Caller> {
  if (findAskingThread(caller.cause) === null) {
    return options.userIDs.includes(caller.actorID) ? { kind: 'user' } : { kind: 'other' };
  }

  const own = caller.cause.filter(
    (subject) => subject.id === CONVERSATION_THREAD_ID || subject.id.startsWith(INBOX_PREFIX),
  );

  const asking = findAskingThread(own);

  if (asking === null) {
    return { kind: 'other' };
  }

  if (asking === CONVERSATION_THREAD_ID) {
    const agentID = await readBoundAgentID(tx, options, ORIGINAL_MEMBERSHIP_ID);

    if (agentID === null) {
      return { kind: 'unbound' };
    }

    return {
      kind: 'inbox',
      inbox: {
        inboxID: asking,
        membershipID: ORIGINAL_MEMBERSHIP_ID,
        threadID: asking,
        isBlind: false,
        row: null,
      },
    };
  }

  const row = await readInboxRow(tx, asking);

  if (row === undefined) {
    return { kind: 'other' };
  }

  const agentID = await readBoundAgentID(tx, options, row.membership_id);

  if (agentID === null) {
    return { kind: 'unbound' };
  }

  return {
    kind: 'inbox',
    inbox: {
      inboxID: asking,
      membershipID: row.membership_id,
      threadID: row.thread_id,
      isBlind: row.is_blind === 1,
      row,
    },
  };
}
