import type { ReadTx } from '@heynixie/kernel';
import type { LOOP_KINDS } from '../constants.ts';
import type { LoopScope } from '../types.ts';
import { parseLoopRecord } from './parse-loop-record.ts';
import type { LoopRecord } from './types.ts';

// The thread can be years long. Use the index on thread, kind and sequence to skip its history.
export async function readRecordsSince(
  tx: ReadTx<LoopScope>,
  threadID: string,
  kind: typeof LOOP_KINDS.message | typeof LOOP_KINDS.turnEnded,
): Promise<readonly LoopRecord[]> {
  const boundary = await tx.db
    .selectFrom('agent_records')
    .select('seq')
    .where('thread_id', '=', threadID)
    .where('kind', '=', kind)
    .orderBy('seq', 'desc')
    .limit(1)
    .executeTakeFirst();

  const rows = await tx.db
    .selectFrom('agent_records')
    .selectAll()
    .where('thread_id', '=', threadID)
    .where('seq', '>', boundary?.seq ?? 0)
    .orderBy('seq')
    .execute();

  return rows.map((row) => parseLoopRecord(row));
}
