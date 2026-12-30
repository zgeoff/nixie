import type { ReadTx } from '@heynixie/kernel';
import type { ChatScope } from '../chat/types.ts';
import type { Participant } from './types.ts';

export function readParticipants(
  tx: ReadTx<ChatScope>,
  threadID: string,
  mode: 'current' | 'historical' | 'departed' = 'current',
): Promise<Participant[]> {
  const members = tx.db
    .selectFrom('conversation_participants')
    .select([
      'membership_id as membershipID',
      'thread_id as threadID',
      'inbox_id as inboxID',
      'agent_id as agentID',
      'model',
    ])
    .where('thread_id', '=', threadID)
    .orderBy('membership_id');

  if (mode === 'historical') {
    return members.execute();
  }

  const operator = mode === 'current' ? 'is' : 'is not';

  return members.where('left_seq', operator, null).execute();
}
