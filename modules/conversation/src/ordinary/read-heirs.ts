import type { ReadTx } from '@heynixie/kernel';
import type { ChatScope } from '../chat/types.ts';
import { readActiveParticipants } from './read-active-participants.ts';
import type { OrdinaryOptions } from './types.ts';

export interface Heir {
  readonly inboxID: string;
  readonly heirInboxID: string;
}

// Each inbox of the agent, with the inbox of another agent that can still take a turn in the same
// thread. A thread with no such agent is left out.
export async function readHeirs(
  tx: ReadTx<ChatScope>,
  agentID: string,
  readAgentName: OrdinaryOptions['readAgentName'],
): Promise<readonly Heir[]> {
  const memberships = await tx.db
    .selectFrom('conversation_participants')
    .select(['thread_id as threadID', 'inbox_id as inboxID'])
    .where('agent_id', '=', agentID)
    .where('left_seq', 'is', null)
    .orderBy('membership_id')
    .execute();

  const heirs = await Promise.all(
    memberships.map(async (membership) => {
      const active = await readActiveParticipants(tx, membership.threadID, readAgentName);

      const heir = active.find((one) => one.agentID !== agentID);

      return heir === undefined ? [] : [{ inboxID: membership.inboxID, heirInboxID: heir.inboxID }];
    }),
  );

  return heirs.flat();
}
