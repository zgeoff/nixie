import type { ReadTx } from '@heynixie/kernel';
import type { LoopScope } from '../types.ts';
import { parseLoopRecord } from './parse-loop-record.ts';
import type { LoopRecord } from './types.ts';

// Every record of the thread, in seq order. The rows hold no words, so this reads no payload.
export async function readThreadRecords(
  tx: ReadTx<LoopScope>,
  threadID: string,
): Promise<readonly LoopRecord[]> {
  const rows = await tx.db
    .selectFrom('agent_records')
    .selectAll()
    .where('thread_id', '=', threadID)
    .orderBy('seq')
    .execute();

  return rows.map((row) => parseLoopRecord(row));
}
