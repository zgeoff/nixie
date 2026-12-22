import type { WriteTx } from '@heynixie/kernel';
import { TASK_SUBJECT_TYPE } from '../../constants.ts';
import type { TaskItemRow, TasksScope } from '../../types.ts';
import { TASK_KINDS } from '../constants.ts';

// Clears the problem of a missed start once a message wakes the task, and writes nothing for any other.
export async function writeTaskWoken(tx: WriteTx<TasksScope>, task: TaskItemRow): Promise<void> {
  if (task.wait_break !== 'held') {
    return;
  }

  const subject = { type: TASK_SUBJECT_TYPE, id: task.task_id } as const;

  await tx.append({ kind: TASK_KINDS.woken, subject, clear: {} });
}
