import type { ReadTx } from '@heynixie/kernel';
import type { ChatScope } from '../chat/types.ts';
import { readThreadSummary } from './read-thread-summary.ts';
import type { OrdinaryOptions } from './types.ts';

export async function readAgentThreads(
  tx: ReadTx<ChatScope>,
  agentID: string,
  options: Pick<OrdinaryOptions, 'readImportedWords' | 'scrubText'>,
) {
  const rows = await tx.db
    .selectFrom('conversation_threads')
    .selectAll()
    .where('thread_id', 'in', (eb) =>
      eb
        .selectFrom('conversation_participants')
        .select('thread_id')
        .where('agent_id', '=', agentID)
        .where('left_seq', 'is', null),
    )
    .orderBy('changed_seq', 'desc')
    .execute();

  return Promise.all(rows.map((row) => readThreadSummary(tx, row, options)));
}
