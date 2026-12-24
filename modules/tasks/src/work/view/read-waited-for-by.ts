import type { ReadTx } from '@heynixie/kernel';
import { TASK_SUBJECT_TYPE } from '../../constants.ts';
import { toSubjectID } from '../../to-subject-id.ts';
import type { TasksScope } from '../../types.ts';
import { readTaskName } from '../state/read-task-name.ts';
import { readTask } from '../state/read-task.ts';
import type { TaskView } from './task-view.ts';

// The tasks that asked this one, and wait for its answer.
export async function readWaitedForBy(
  tx: ReadTx<TasksScope>,
  taskID: string,
): Promise<TaskView['waitedForBy']> {
  const asks = await tx.db
    .selectFrom('tasks_asks')
    .select('task_id')
    .where('asked', '=', taskID)
    .orderBy('since_ms')
    .execute();

  const askers: TaskView['waitedForBy'] = [];

  for (const ask of asks) {
    const asker = await readTask(tx, ask.task_id);

    if (asker !== null) {
      askers.push({
        taskID: toSubjectID(asker.task_id, TASK_SUBJECT_TYPE),
        name: await readTaskName(tx, asker),
      });
    }
  }

  return askers;
}
