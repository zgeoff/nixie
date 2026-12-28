import type { ReadTx } from '@heynixie/kernel';
import type { ChatScope } from '../../chat/types.ts';
import { CONVERSATION_THREAD_ID } from '../../constants.ts';
import { ORIGINAL_MEMBERSHIP_ID } from '../constants.ts';
import type { Recipient } from '../resolve-recipient-inbox.ts';

// The participants of a thread. The main chat's is the assistant's own.
export async function readParticipants(
  tx: ReadTx<ChatScope>,
  threadID: string,
): Promise<readonly Recipient[]> {
  if (threadID === CONVERSATION_THREAD_ID) {
    return [{ threadID, membershipID: ORIGINAL_MEMBERSHIP_ID }];
  }

  const rows = await tx.db
    .selectFrom('conversation_memberships')
    .select('membership_id')
    .where('thread_id', '=', threadID)
    .execute();

  return rows.map((row) => ({ threadID, membershipID: row.membership_id }));
}
