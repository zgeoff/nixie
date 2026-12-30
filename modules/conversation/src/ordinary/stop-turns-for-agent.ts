import type { ModelThreads } from '@heynixie/agent';
import type { WriteTx } from '@heynixie/kernel';
import type { ChatScope } from '../chat/types.ts';

// Ends the agent's open turn in each thread. Call it in the transaction that stops the agent's cause,
// because no later step can end the turn.
export async function stopTurnsForAgent(
  tx: WriteTx<ChatScope>,
  chat: Pick<ModelThreads, 'stopTurn'>,
  agentID: string,
): Promise<void> {
  const memberships = await tx.db
    .selectFrom('conversation_participants')
    .select('inbox_id as inboxID')
    .where('agent_id', '=', agentID)
    .where('left_seq', 'is', null)
    .orderBy('membership_id')
    .execute();

  for (const membership of memberships) {
    await chat.stopTurn(tx.wired, membership.inboxID);
  }
}
