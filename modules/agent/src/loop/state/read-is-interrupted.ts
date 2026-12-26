import type { ReadTx } from '@heynixie/kernel';
import { LOOP_KINDS } from '../constants.ts';
import type { LoopScope } from '../types.ts';
import { parseLoopRecord } from './parse-loop-record.ts';

export async function readIsInterrupted(
  tx: ReadTx<LoopScope>,
  threadID: string,
  turnID: string,
): Promise<boolean> {
  const rows = await tx.db
    .selectFrom('agent_records')
    .selectAll()
    .where('thread_id', '=', threadID)
    .where('kind', '=', LOOP_KINDS.interrupt)
    .execute();

  return rows
    .map((row) => parseLoopRecord(row))
    .some((record) => record.kind === 'interrupt' && record.turnID === turnID);
}
