import type { ReadTx } from '@heynixie/kernel';
import { TASK_SUBJECT_TYPE } from '../../constants.ts';
import { toSubjectID } from '../../to-subject-id.ts';
import type { TasksScope } from '../../types.ts';
import { readTaskName } from '../state/read-task-name.ts';
import { readTask } from '../state/read-task.ts';
import type { TaskView } from './task-view.ts';

// A task by its ID and its name, or null once it was forgotten.
export async function readNamedView(
  tx: ReadTx<TasksScope>,
  taskID: string,
): Promise<TaskView['startedBy']> {
  const task = await readTask(tx, taskID);

  return task === null
    ? null
    : {
        taskID: toSubjectID(task.task_id, TASK_SUBJECT_TYPE),
        name: await readTaskName(tx, task),
      };
}
