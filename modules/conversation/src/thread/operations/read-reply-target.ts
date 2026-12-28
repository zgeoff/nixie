import type { ReadTx } from '@heynixie/kernel';
import type { ChatScope } from '../../chat/types.ts';
import { CONVERSATION_THREAD_ID } from '../../constants.ts';
import { ORIGINAL_MEMBERSHIP_ID } from '../constants.ts';
import { readPublications } from '../state/read-publications.ts';
import type { Caller, ThreadParts } from '../types.ts';

export interface ReplyTarget {
  readonly threadID: string;
  readonly messageID: string;
}

// The inbox that wrote the message a reply answers, null when the user did, or undefined when the
// caller has no such message to answer.
export async function readReplyTarget(
  tx: ReadTx<ChatScope>,
  parts: Pick<ThreadParts, 'main'>,
  caller: Caller,
  target: ReplyTarget,
): Promise<string | null | undefined> {
  const membershipID = caller.kind === 'inbox' ? caller.inbox.membershipID : null;

  const [publication] = await readPublications(tx, {
    threadID: target.threadID,
    messageID: target.messageID,
    ...(membershipID === null ? {} : { membershipID }),
    limit: 1,
  });

  if (publication !== undefined) {
    return publication.sender_inbox_id;
  }

  if (
    target.threadID !== CONVERSATION_THREAD_ID ||
    (membershipID !== null && membershipID !== ORIGINAL_MEMBERSHIP_ID)
  ) {
    return undefined;
  }

  const [message] = await parts.main.readMessages(tx.wired, {
    messageID: target.messageID,
    limit: 1,
  });

  if (message === undefined) {
    return undefined;
  }

  return message.from.kind === 'thread' ? message.from.threadID : null;
}
