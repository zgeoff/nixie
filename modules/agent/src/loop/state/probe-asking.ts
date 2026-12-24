import type { ReadTx } from '@heynixie/kernel';
import { LOOP_KINDS } from '../constants.ts';
import type { LoopScope } from '../types.ts';

// Whether a request of the thread to the model is out.
export async function probeAsking(tx: ReadTx<LoopScope>, threadID: string): Promise<boolean> {
  const last = await tx.db
    .selectFrom('agent_records')
    .select('kind')
    .where('thread_id', '=', threadID)
    .orderBy('seq', 'desc')
    .limit(1)
    .executeTakeFirst();

  return last?.kind === LOOP_KINDS.requestStarted;
}
