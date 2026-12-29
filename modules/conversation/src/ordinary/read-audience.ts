import type { ReadTx } from '@heynixie/kernel';
import type { ChatScope } from '../chat/types.ts';
import { readParticipants } from './read-participants.ts';
import type { ThreadAudience } from './types.ts';

export async function readAudience(
  tx: ReadTx<ChatScope>,
  threadID: string,
): Promise<ThreadAudience | null> {
  const thread = await tx.db
    .selectFrom('conversation_threads')
    .select('membership_version as membershipVersion')
    .where('thread_id', '=', threadID)
    .executeTakeFirst();

  return thread === undefined
    ? null
    : { ...thread, participants: await readParticipants(tx, threadID) };
}
