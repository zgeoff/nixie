import type { ReadTx } from '@heynixie/kernel';
import type { TasksScope } from '../../types.ts';
import { readTask } from '../state/read-task.ts';
import type { TaskItem } from '../types.ts';

// The task that started this one, while it lasts, or null.
export async function readOpenStarter(
  tx: Pick<ReadTx<TasksScope>, 'db'>,
  task: Pick<TaskItem, 'started_by'>,
): Promise<TaskItem | null> {
  const starter = task.started_by === null ? null : await readTask(tx, task.started_by);

  return starter?.state === 'open' ? starter : null;
}
