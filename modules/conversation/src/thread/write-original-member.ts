import type { WriteTx } from '@heynixie/kernel';
import type { ChatScope, CreateConversationOptions } from '../chat/types.ts';
import { CONVERSATION_THREAD_ID } from '../constants.ts';
import { MEMBERSHIP_SUBJECT, ORIGINAL_MEMBERSHIP_ID, THREAD_KINDS } from './constants.ts';

// Records which agent the original inbox runs as, once. With no binding it records nothing.
export async function writeOriginalMember(
  tx: WriteTx<ChatScope>,
  options: Pick<CreateConversationOptions, 'readAgentID'>,
): Promise<void> {
  const agentID = await options.readAgentID(tx.wired);

  if (agentID === null) {
    return;
  }

  const row = await tx.db
    .selectFrom('conversation_memberships')
    .select('membership_id')
    .where('membership_id', '=', ORIGINAL_MEMBERSHIP_ID)
    .executeTakeFirst();

  if (row !== undefined) {
    return;
  }

  await tx.append({
    kind: THREAD_KINDS.memberAdded,
    subject: { type: MEMBERSHIP_SUBJECT, id: ORIGINAL_MEMBERSHIP_ID },
    clear: { threadID: CONVERSATION_THREAD_ID, agentID },
  });
}
