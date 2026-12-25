import type { ReadTx } from '@heynixie/kernel';
import type { TasksScope } from '../../types.ts';
import { readTask } from '../state/read-task.ts';
import type { TaskItem } from '../types.ts';

// Whether the user's yes to the task that started this one covers it, which holds while that one lasts.
export async function probeCovered(
  tx: Pick<ReadTx<TasksScope>, 'db'>,
  task: Pick<TaskItem, 'started_by'>,
): Promise<boolean> {
  const starter = task.started_by === null ? null : await readTask(tx, task.started_by);

  if (starter?.state !== 'open') {
    return false;
  }

  return starter.card === 'covered' ? probeCovered(tx, starter) : starter.card === 'yes';
}
