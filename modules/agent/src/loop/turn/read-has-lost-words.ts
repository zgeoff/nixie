import type { ReadTx } from '@heynixie/kernel';
import type { LoopScope } from '../types.ts';
import type { StepRun } from './types.ts';

// Whether a record whose words the request holds has lost them since the step read it. A forget of
// anything else changes nothing, such as a message that only the summary covers.
export async function readHasLostWords(
  tx: ReadTx<LoopScope>,
  run: Pick<StepRun, 'thread'>,
  recordIDs: ReadonlySet<string>,
): Promise<boolean> {
  const rows = await tx.db
    .selectFrom('agent_records')
    .select('event_id')
    .where('thread_id', '=', run.thread.threadID)
    .where('erased', '=', 1)
    .execute();

  return rows.some((row) => recordIDs.has(row.event_id));
}
