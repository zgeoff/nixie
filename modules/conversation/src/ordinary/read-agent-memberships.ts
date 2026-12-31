import type { ReadTx } from '@heynixie/kernel';
import type { ChatScope } from '../chat/types.ts';

export interface AgentMembership {
  readonly threadID: string;
  readonly inboxID: string;
}

// Each thread the agent takes part in now, with its inbox there.
export function readAgentMemberships(
  tx: ReadTx<ChatScope>,
  agentID: string,
): Promise<AgentMembership[]> {
  return tx.db
    .selectFrom('conversation_participants')
    .select(['thread_id as threadID', 'inbox_id as inboxID'])
    .where('agent_id', '=', agentID)
    .where('left_seq', 'is', null)
    .orderBy('membership_id')
    .execute();
}
