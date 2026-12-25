import type { ReadTx, SubjectRef } from '@heynixie/kernel';
import { RUN_SUBJECT_TYPE, TASK_SUBJECT_TYPE } from '../../constants.ts';
import type { TasksScope } from '../../types.ts';
import { pickActionNames } from '../choice/pick-action-names.ts';
import { pickGivenOperations } from '../choice/pick-given-operations.ts';
import { readAccounts } from '../choice/read-accounts.ts';
import { readTaskTools } from '../read-task-tools.ts';
import { readTaskName } from '../state/read-task-name.ts';
import { readTask } from '../state/read-task.ts';
import type { TaskDefinition } from '../state/stored-definition.ts';
import type { TaskGrant, TaskItem, TaskParts } from '../types.ts';
import { collectGrantSettings } from './collect-grant-settings.ts';

// What rules for the task would cover, or null for a subject that is no task, for no such task and for
// one that has ended.
export async function readTaskGrant(
  tx: ReadTx<TasksScope>,
  parts: Pick<TaskParts, 'options'>,
  subject: SubjectRef,
): Promise<TaskGrant | null> {
  const task = subject.type === TASK_SUBJECT_TYPE ? await readTask(tx, subject.id) : null;

  return task?.state === 'open' ? readOpenGrant(tx, parts, task) : null;
}

// A task that names no tools has every one that a task may use, so its card lists them all.
export async function readOpenGrant(
  tx: ReadTx<TasksScope>,
  parts: Pick<TaskParts, 'options'>,
  task: TaskItem,
): Promise<TaskGrant> {
  const definition = task.definition;
  const covered = task.covered;

  const accounts = await readAccounts(tx, parts);

  const tools = readTaskTools(parts);
  const toOperations = (one: TaskDefinition) => pickGivenOperations(tools, pickActionNames(one));

  return {
    name: `the task "${await readTaskName(tx, task)}"`,
    runType: RUN_SUBJECT_TYPE,
    operations: toOperations(definition),
    places: definition.places,
    settings: collectGrantSettings(covered, definition, accounts),
    had:
      covered === null ? null : { operations: toOperations(covered), places: [...covered.places] },
    runsAgain: task.is_ongoing === 1 || definition.startsOn !== null,
  };
}
