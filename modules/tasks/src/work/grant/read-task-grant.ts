import type { ReadTx, SubjectRef } from '@heynixie/kernel';
import { RUN_SUBJECT_TYPE, TASK_SUBJECT_TYPE } from '../../constants.ts';
import type { TasksScope } from '../../types.ts';
import { pickGivenChoice } from '../choice/pick-given-choice.ts';
import { pickGivenOperations } from '../choice/pick-given-operations.ts';
import { readAccounts } from '../choice/read-accounts.ts';
import { readTaskTools } from '../read-task-tools.ts';
import { readTaskName } from '../state/read-task-name.ts';
import { readTask } from '../state/read-task.ts';
import { readWholeTask } from '../state/read-whole-task.ts';
import type { TaskDefinition } from '../state/stored-definition.ts';
import type { TaskGrant, TaskItem, TaskParts } from '../types.ts';
import { collectGrantSettings } from './collect-grant-settings.ts';
import { isRunAgain } from './is-run-again.ts';
import { renderQuotedName } from './render-quoted-name.ts';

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
  const whole = await readWholeTask(tx, task);

  const definition = whole.definition;
  const covered = whole.covered;

  const name = await readTaskName(tx, task);
  const accounts = await readAccounts(tx, parts);

  const tools = readTaskTools(parts);

  const toOperations = (one: TaskDefinition) =>
    pickGivenOperations(tools, pickGivenChoice(one, parts.options.settingTools));

  return {
    name: `the task ${renderQuotedName(name)}`,
    runType: RUN_SUBJECT_TYPE,
    operations: toOperations(definition),
    places: definition.places,
    settings: collectGrantSettings(covered, definition, accounts),
    had:
      covered === null ? null : { operations: toOperations(covered), places: [...covered.places] },
    runsAgain: isRunAgain(task),
  };
}
