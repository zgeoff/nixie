import type { ReadTx, WiredTx } from '@heynixie/kernel';
import type { ChatThread } from '../chat/operations/types.ts';
import type { ChatScope } from '../chat/types.ts';
import { ORIGINAL_MEMBERSHIP_ID } from './constants.ts';
import { readThreadAccess } from './read-thread-access.ts';
import { readPublications } from './state/read-publications.ts';
import type { Caller, ThreadParts } from './types.ts';

export interface ForgetAsk {
  readonly messageID: string;
  readonly caller: Exclude<Caller, { readonly kind: 'unbound' }>;
}

// The runner thread that holds the message a forget names, as the caller may reach it. Forgetting
// through it erases each copy of the message too. A message the caller may not read is not found.
export async function readForgetThread(
  tx: ReadTx<ChatScope>,
  parts: ThreadParts,
  main: ChatThread,
  asked: ForgetAsk,
): Promise<ChatThread> {
  const caller = asked.caller;

  const delivery = await tx.db
    .selectFrom('conversation_deliveries')
    .select('message_id')
    .where('copy_message_id', '=', asked.messageID)
    .executeTakeFirst();

  const sourceID = delivery?.message_id ?? asked.messageID;

  const holder = await readHolder(tx, caller, sourceID);

  if (holder === null) {
    const isMain = caller.kind !== 'inbox' || caller.inbox.membershipID === ORIGINAL_MEMBERSHIP_ID;

    return isMain ? main : bindThread(parts, main, { inboxID: caller.inbox.inboxID, copies: [] });
  }

  const copies = await tx.db
    .selectFrom('conversation_deliveries')
    .select(['inbox_id', 'copy_message_id'])
    .where('message_id', '=', sourceID)
    .where('copy_message_id', '!=', sourceID)
    .execute();

  return bindThread(parts, main, { inboxID: holder, copies, sourceID });
}

// The inbox whose record holds a published message that the caller reads, or null for none.
async function readHolder(
  tx: ReadTx<ChatScope>,
  caller: Caller,
  messageID: string,
): Promise<string | null> {
  const published = await tx.db
    .selectFrom('conversation_publications')
    .select(['thread_id', 'inbox_id', 'sender_inbox_id'])
    .where('message_id', '=', messageID)
    .execute();

  for (const publication of published) {
    if (caller.kind === 'user') {
      return publication.inbox_id;
    }

    // Anything else reaches the main chat alone.
    if (caller.kind !== 'inbox') {
      return null;
    }

    const [readable] = await readPublications(tx, {
      threadID: publication.thread_id,
      messageID,
      membershipID: caller.inbox.membershipID,
      limit: 1,
    });

    // Its own words it may forget wherever it wrote them. Another's only in a thread it reads now.
    const access = await readThreadAccess(tx, caller, publication.thread_id);

    const isReached = access.isReadable || publication.sender_inbox_id === caller.inbox.inboxID;

    if (readable !== undefined && isReached) {
      return publication.inbox_id;
    }
  }

  return null;
}

interface Holding {
  readonly inboxID: string;
  readonly copies: readonly { readonly inbox_id: string; readonly copy_message_id: string }[];

  // The ID the message is kept under, where the caller named a copy of it.
  readonly sourceID?: string;
}

function bindThread(parts: ThreadParts, main: ChatThread, holding: Holding): ChatThread {
  const inboxID = holding.inboxID;

  return {
    ...main,
    threadID: inboxID,
    readMessages: (wired, query) =>
      parts.chat.readRecord(wired, inboxID, {
        ...query,
        ...(holding.sourceID === undefined || query.messageID === undefined
          ? {}
          : { messageID: holding.sourceID }),
      }),
    forgetMessage: async (wired: WiredTx, messageID: string) => {
      const sourceID = holding.sourceID ?? messageID;

      const forgotten = await parts.chat.forgetMessage(wired, inboxID, sourceID);

      for (const copy of holding.copies) {
        await parts.chat.forgetMessage(wired, copy.inbox_id, copy.copy_message_id);
      }

      return forgotten;
    },
  };
}
