import type { ReadTx } from '@heynixie/kernel';
import type { ChatScope } from '../../chat/types.ts';
import { CONVERSATION_THREAD_ID } from '../../constants.ts';
import { ORIGINAL_MEMBERSHIP_ID } from '../constants.ts';
import { readInboxRow } from './read-inbox-row.ts';

// The membership that an inbox reads and writes as, or null for an unknown inbox.
export async function readMembershipID(
  tx: ReadTx<ChatScope>,
  inboxID: string,
): Promise<string | null> {
  if (inboxID === CONVERSATION_THREAD_ID) {
    return ORIGINAL_MEMBERSHIP_ID;
  }

  const row = await readInboxRow(tx, inboxID);

  return row?.membership_id ?? null;
}
