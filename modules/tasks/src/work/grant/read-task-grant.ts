import type { ReadTx, SubjectRef } from '@heynixie/kernel';
import { RUN_SUBJECT_TYPE, TASK_SUBJECT_TYPE } from '../../constants.ts';
import type { TasksScope } from '../../types.ts';
import { parseActions } from '../choice/parse-actions.ts';
import { pickGivenOperations } from '../choice/pick-given-operations.ts';
import { readTaskTools } from '../read-task-tools.ts';
import { readTaskName } from '../state/read-task-name.ts';
import { readTask } from '../state/read-task.ts';
import type { TaskGrant, TaskParts } from '../types.ts';

// What rules for the task would cover, or null for a subject that is no task, for no such task and for
// one that has ended.
export async function readTaskGrant(
  tx: ReadTx<TasksScope>,
  parts: Pick<TaskParts, 'options' | 'waits'>,
  subject: SubjectRef,
): Promise<TaskGrant | null> {
  const task = subject.type === TASK_SUBJECT_TYPE ? await readTask(tx, subject.id) : null;

  if (task?.state !== 'open') {
    return null;
  }

  const actions = parseActions(task.actions);

  const wait = await parts.waits.read(tx.wired, task.task_id);

  return {
    name: `the task "${await readTaskName(tx, task)}"`,
    runType: RUN_SUBJECT_TYPE,
    operations: actions === null ? [] : pickGivenOperations(readTaskTools(parts), actions),
    places: [],
    settings: [],
    had: null,
    runsAgain: task.is_ongoing === 1 || wait !== null,
  };
}
