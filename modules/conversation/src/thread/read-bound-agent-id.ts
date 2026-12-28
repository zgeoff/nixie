import type { ReadTx } from '@heynixie/kernel';
import type { ChatScope, CreateConversationOptions } from '../chat/types.ts';
import { ORIGINAL_MEMBERSHIP_ID } from './constants.ts';

// The registry's ID of the agent that a membership's work runs as, or null when no binding holds: the
// original agent has none, or the membership records another agent.
export async function readBoundAgentID(
  tx: ReadTx<ChatScope>,
  options: Pick<CreateConversationOptions, 'readAgentID'>,
  membershipID: string,
): Promise<string | null> {
  const originalID = await options.readAgentID(tx.wired);

  const row = await tx.db
    .selectFrom('conversation_memberships')
    .select('agent_id')
    .where('membership_id', '=', membershipID)
    .executeTakeFirst();

  // The main chat keeps a row only once something is set for it.
  if (row === undefined) {
    return membershipID === ORIGINAL_MEMBERSHIP_ID ? originalID : null;
  }

  return row.agent_id === originalID ? originalID : null;
}
