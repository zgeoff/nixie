import { writeHeartbeat } from '../state/write-heartbeat.ts';
import type { StepRun } from './types.ts';

// Wakes an idle thread whose heartbeat is due. Returns whether it queued a wake.
export async function runHeartbeat(run: StepRun): Promise<boolean> {
  const thread = run.thread;

  // A read first, so a thread with no heartbeat opens no write.
  const readsNone = await run.ctx.read(async (tx) => {
    const afterMs = await thread.readHeartbeatMs(tx.wired);

    return afterMs === null;
  });

  if (readsNone) {
    return false;
  }

  return run.ctx.write(async (tx) => {
    const afterMs = await thread.readHeartbeatMs(tx.wired);

    return afterMs === null
      ? false
      : writeHeartbeat(tx, {
          threadID: thread.threadID,
          afterMs,
          zone: run.runtime.timeZone,
          records: run.allRecords,
        });
  });
}
