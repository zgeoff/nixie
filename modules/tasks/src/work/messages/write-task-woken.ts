import type { WriteTx } from '@heynixie/kernel';
import { TASK_SUBJECT_TYPE } from '../../constants.ts';
import type { TasksScope } from '../../types.ts';
import { TASK_KINDS } from '../constants.ts';
import { readOpenRuns } from '../state/read-open-runs.ts';
import type { TaskItem } from '../types.ts';

// Clears the problem of a missed start, or of an answer that didn't wake the task, once a message wakes
// it, and writes nothing for any other.
export async function writeTaskWoken(tx: WriteTx<TasksScope>, task: TaskItem): Promise<void> {
  const runs = await readOpenRuns(tx, task.task_id);

  const isUnheard = runs.some((run) => run.has_unheard === 1);

  if (task.wait_break !== 'held' && !isUnheard) {
    return;
  }

  const subject = { type: TASK_SUBJECT_TYPE, id: task.task_id } as const;

  await tx.append({ kind: TASK_KINDS.woken, subject, clear: {} });
}
