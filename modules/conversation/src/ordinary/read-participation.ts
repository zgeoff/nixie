import type { ReadTx } from '@heynixie/kernel';
import type { ChatScope } from '../chat/types.ts';
import type { Participant } from './types.ts';

export async function readParticipation(
  tx: ReadTx<ChatScope>,
  inboxID: string,
  mode: 'current' | 'historical' = 'current',
): Promise<Participant | null> {
  const row = await tx.db
    .selectFrom('conversation_participants')
    .select([
      'membership_id as membershipID',
      'thread_id as threadID',
      'inbox_id as inboxID',
      'agent_id as agentID',
      'model',
      'left_seq as leftSeq',
    ])
    .where('inbox_id', '=', inboxID)
    .executeTakeFirst();

  if (row === undefined || (mode === 'current' && row.leftSeq !== null)) {
    return null;
  }

  const { leftSeq: _leftSeq, ...membership } = row;

  return membership;
}
