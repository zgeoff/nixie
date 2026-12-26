import type { ReadTx } from '@heynixie/kernel';
import type { TaskRunRow, TasksScope } from '../../types.ts';
import type { TaskParts } from '../types.ts';

// Whether any of the task's open runs works. One that was interrupted and has nothing new to read works
// on only once a message comes.
export async function probeAtWork(
  tx: ReadTx<TasksScope>,
  parts: Pick<TaskParts, 'work'>,
  runs: readonly Pick<TaskRunRow, 'thread_id'>[],
): Promise<boolean> {
  for (const run of runs) {
    const turn = await parts.work.readTurnState(tx.wired, run.thread_id);
    const waiting = await parts.work.readWaiting(tx.wired, run.thread_id);

    if (turn !== 'interrupted' || waiting > 0) {
      return true;
    }
  }

  return false;
}
