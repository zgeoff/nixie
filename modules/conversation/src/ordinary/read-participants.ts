import type { ReadTx } from '@heynixie/kernel';
import type { ChatScope } from '../chat/types.ts';
import type { Participant } from './types.ts';

export function readParticipants(tx: ReadTx<ChatScope>, threadID: string): Promise<Participant[]> {
  return tx.db
    .selectFrom('conversation_participants')
    .select([
      'membership_id as membershipID',
      'thread_id as threadID',
      'inbox_id as inboxID',
      'agent_id as agentID',
      'model',
    ])
    .where('thread_id', '=', threadID)
    .where('left_seq', 'is', null)
    .orderBy('membership_id')
    .execute();
}
