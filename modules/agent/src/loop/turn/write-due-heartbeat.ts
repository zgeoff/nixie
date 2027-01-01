import type { WriteTx } from '@heynixie/kernel';
import { writeHeartbeat } from '../state/write-heartbeat.ts';
import type { LoopScope } from '../types.ts';
import type { StepRun } from './types.ts';

// Queues the wake of a heartbeat that is still due. It belongs in the write that opens the woken
// turn, so a change of the heartbeat can't come between the two.
export async function writeDueHeartbeat(tx: WriteTx<LoopScope>, run: StepRun): Promise<void> {
  const afterMs = await run.thread.readHeartbeatMs(tx.wired);

  if (afterMs === null) {
    return;
  }

  await writeHeartbeat(tx, {
    threadID: run.thread.threadID,
    afterMs,
    zone: run.runtime.timeZone,
    records: run.allRecords,
  });
}
