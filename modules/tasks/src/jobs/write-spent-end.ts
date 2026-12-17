import type { WriteTx } from '@heynixie/kernel';
import { TASK_SUBJECT_TYPE } from '../constants.ts';
import { readTaskRow } from '../state/read-task-row.ts';
import type { ArmedTimer, JobRow, TasksScope } from '../types.ts';

// A job with no slot left ends its idle task, so cleanup erases the task's transcript.
export async function writeSpentEnd(
  tx: WriteTx<TasksScope>,
  row: JobRow,
  armed: ArmedTimer,
): Promise<void> {
  if (armed.key !== null) {
    return;
  }

  const task = await readTaskRow(tx, row.task_id);

  if (task?.state !== 'idle') {
    return;
  }

  await tx.append({
    kind: 'tasks.ended',
    subject: { type: TASK_SUBJECT_TYPE, id: row.task_id },
    clear: { state: 'done' },
  });
}
