import type { WriteTx } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import type { ChatScope } from '../chat/types.ts';
import { CONVERSATION_THREAD_ID } from '../constants.ts';
import { ORIGINAL_MEMBERSHIP_ID } from './constants.ts';
import { useLimitsSchema } from './schema/use-limits-schema.ts';
import { readThreadInboxes } from './state/read-thread-inboxes.ts';
import type { ThreadParts } from './types.ts';
import { writeInboxOpened } from './write-inbox-opened.ts';

const storedOperations = z.array(z.string());

export interface Recipient {
  readonly threadID: string;
  readonly membershipID: string;
}

// Where a post reaches one participant: its check while one is open, else its chat. A participant
// with neither gets a follow-up chat, which keeps the limits of the work before it.
export async function resolveRecipientInbox(
  tx: WriteTx<ChatScope>,
  parts: Pick<ThreadParts, 'chat' | 'main'>,
  recipient: Recipient,
): Promise<string> {
  if (recipient.membershipID === ORIGINAL_MEMBERSHIP_ID) {
    await parts.main.open(tx.wired);

    return CONVERSATION_THREAD_ID;
  }

  const inboxes = await readThreadInboxes(tx, recipient.threadID);

  const own = inboxes.filter((inbox) => inbox.membership_id === recipient.membershipID);
  const check = own.find((inbox) => inbox.kind === 'check' && inbox.state === 'open');
  const current = check ?? own.findLast((inbox) => inbox.kind === 'chat' && inbox.state === 'open');

  if (current !== undefined) {
    return current.inbox_id;
  }

  const last = own.at(-1);

  invariant(last !== undefined, 'a participant has had work on its thread');

  const opened = await writeInboxOpened(tx, parts, {
    threadID: recipient.threadID,
    membershipID: recipient.membershipID,
    kind: 'chat',
    continuesInboxID: last.inbox_id,
    returnInboxID: null,
    returnWake: false,
    reportThreadID: null,
    isBlind: last.is_blind === 1,
    operations:
      last.operations === null ? null : storedOperations.parse(JSON.parse(last.operations)),

    // A limit to some of a server's tools ends with the run it was set on, so the inbox keeps it.
    onlyUses: useLimitsSchema.parse(JSON.parse(last.only_uses)),

    // What the work before could not do stays with its thread, so the follow-up starts from it.
    startedBy: last.inbox_id,
  });

  return opened.inboxID;
}
