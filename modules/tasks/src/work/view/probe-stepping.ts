import type { ReadTx } from '@heynixie/kernel';
import type { TaskRunRow, TasksScope } from '../../types.ts';
import type { TaskParts } from '../types.ts';

// Whether a step of the run is under way, which a pause lets end. A step that tries the model again takes
// no message, so only its request shows that it works.
export async function probeStepping(
  tx: ReadTx<TasksScope>,
  parts: Pick<TaskParts, 'work'>,
  run: Pick<TaskRunRow, 'thread_id'> | null,
): Promise<boolean> {
  if (run === null) {
    return false;
  }

  const isStepping = await parts.work.isStepping(tx.wired, run.thread_id);
  const turn = await parts.work.readTurnState(tx.wired, run.thread_id);

  return isStepping || turn === 'asking';
}
