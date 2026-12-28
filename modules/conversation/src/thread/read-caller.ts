import type { ReadTx } from '@heynixie/kernel';
import { findAskingThread } from '@heynixie/threads';
import type { ChatScope, CreateConversationOptions } from '../chat/types.ts';
import { CONVERSATION_THREAD_ID } from '../constants.ts';
import { MAIN_MEMBERSHIP_ID } from './constants.ts';
import { readBoundAgentID } from './read-bound-agent-id.ts';
import { readInboxRow } from './state/read-inbox-row.ts';
import type { Caller, ConversationCaller } from './types.ts';

// An action under a thread is that thread's agent's, whoever's ID it carries.
export async function readCaller(
  tx: ReadTx<ChatScope>,
  options: Pick<CreateConversationOptions, 'userIDs' | 'readOriginalAgentID'>,
  caller: ConversationCaller,
): Promise<Caller> {
  const asking = findAskingThread(caller.cause);

  if (asking === null) {
    return options.userIDs.includes(caller.actorID) ? { kind: 'user' } : { kind: 'other' };
  }

  if (asking === CONVERSATION_THREAD_ID) {
    const agentID = await readBoundAgentID(tx, options, MAIN_MEMBERSHIP_ID);

    if (agentID === null) {
      return { kind: 'unbound' };
    }

    return {
      kind: 'inbox',
      inbox: {
        inboxID: asking,
        membershipID: MAIN_MEMBERSHIP_ID,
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
