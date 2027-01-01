import type { ReadTx } from '@heynixie/kernel';
import type { ChatScope } from '../chat/types.ts';
import { readParticipation } from './read-participation.ts';
import type { OrdinaryOptions } from './types.ts';

const MINUTE_MS = 60_000;

// How long the agent behind an inbox sits idle before its heartbeat, or null for none: the thread
// has none, or the agent left it or was retired.
export async function readHeartbeatMs(
  tx: ReadTx<ChatScope>,
  inboxID: string,
  readAgentName: OrdinaryOptions['readAgentName'],
): Promise<number | null> {
  const participant = await readParticipation(tx, inboxID);

  if (participant === null || (await readAgentName(tx.wired, participant.agentID)) === null) {
    return null;
  }

  const thread = await tx.db
    .selectFrom('conversation_threads')
    .select('heartbeat_minutes')
    .where('thread_id', '=', participant.threadID)
    .executeTakeFirst();

  const minutes = thread?.heartbeat_minutes ?? null;

  return minutes === null ? null : minutes * MINUTE_MS;
}
