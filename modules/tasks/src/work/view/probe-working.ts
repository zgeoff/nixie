import type { ReadTx } from '@heynixie/kernel';
import type { TaskRunRow, TasksScope } from '../../types.ts';
import type { TaskParts } from '../types.ts';

// Whether a turn of the run works, or a message is about to open one. A run that waits for an answer, a
// card or a trigger of its own works no turn.
export async function probeWorking(
  tx: ReadTx<TasksScope>,
  parts: Pick<TaskParts, 'work'>,
  run: Pick<TaskRunRow, 'thread_id'> | null,
): Promise<boolean> {
  if (run === null) {
    return false;
  }

  const waiting = await parts.work.readWaiting(tx.wired, run.thread_id);

  if (waiting > 0) {
    return true;
  }

  const turn = await parts.work.readTurnState(tx.wired, run.thread_id);

  return turn === 'open' || turn === 'asking' || turn === 'summing-up';
}
