import type { ReadTx } from '@heynixie/kernel';
import { LOOP_KINDS } from '../constants.ts';
import type { LoopScope } from '../types.ts';
import { parseLoopRecord } from './parse-loop-record.ts';

// Whether the thread's last turn was interrupted, and no turn has opened since.
export async function probeInterrupted(tx: ReadTx<LoopScope>, threadID: string): Promise<boolean> {
  const row = await tx.db
    .selectFrom('agent_records')
    .selectAll()
    .where('thread_id', '=', threadID)
    .where('kind', 'in', [LOOP_KINDS.input, LOOP_KINDS.turnEnded])
    .orderBy('seq', 'desc')
    .limit(1)
    .executeTakeFirst();

  const newest = row === undefined ? null : parseLoopRecord(row);

  return newest?.kind === 'turn-ended' && newest.outcome === 'interrupted';
}
