import type { ReadTx } from '@heynixie/kernel';
import { LOOP_KINDS } from '../constants.ts';
import type { LoopScope } from '../types.ts';
import { parseLoopRecord } from './parse-loop-record.ts';
import type { LoopRecord } from './types.ts';

// The thread's records since the model last answered it, in seq order. A thread can be years long, so
// this reads no more of it.
export async function readRecordsSinceAnswer(
  tx: ReadTx<LoopScope>,
  threadID: string,
): Promise<readonly LoopRecord[]> {
  const answer = await tx.db
    .selectFrom('agent_records')
    .select('seq')
    .where('thread_id', '=', threadID)
    .where('kind', '=', LOOP_KINDS.message)
    .orderBy('seq', 'desc')
    .limit(1)
    .executeTakeFirst();

  const rows = await tx.db
    .selectFrom('agent_records')
    .selectAll()
    .where('thread_id', '=', threadID)
    .where('seq', '>', answer?.seq ?? 0)
    .orderBy('seq')
    .execute();

  return rows.map((row) => parseLoopRecord(row));
}
