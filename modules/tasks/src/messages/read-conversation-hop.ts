import type { ReadTx } from '@heynixie/kernel';
import { CONVERSATION_ID } from '../constants.ts';
import type { TasksScope } from '../types.ts';

export interface ConversationHop {
  readonly hop: number;

  // true when the owner already heard, since they last wrote, that messages passed the limit.
  readonly isLimitTold: boolean;
}

// The main thread counts from the owner's newest message: the highest hop of what tasks delivered
// to it since, or 0.
export async function readConversationHop(
  tx: ReadTx<TasksScope>,
  ownerAtMs: number | null,
): Promise<ConversationHop> {
  const rows = await tx.db
    .selectFrom('tasks_messages')
    .select(['kind', 'state', 'hop'])
    .where('to_task', '=', CONVERSATION_ID)
    .where('sent_at_ms', '>', ownerAtMs ?? -1)
    .execute();

  const hops = rows
    .filter((row) => row.kind !== 'notice' && row.state === 'sent')
    .map((row) => row.hop);

  return { hop: Math.max(0, ...hops), isLimitTold: rows.some((row) => row.kind === 'notice') };
}
