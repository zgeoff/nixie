import type { WriteTx } from '@heynixie/kernel';
import { TASK_SUBJECT_TYPE } from '../../constants.ts';
import type { TasksScope } from '../../types.ts';
import { pickGivenChoice } from '../choice/pick-given-choice.ts';
import { pickKeptOperations } from '../choice/pick-kept-operations.ts';
import { readTaskTools } from '../read-task-tools.ts';
import { readOpenRuns } from '../state/read-open-runs.ts';
import { readTask } from '../state/read-task.ts';
import { readWholeTask } from '../state/read-whole-task.ts';
import type { TaskParts } from '../types.ts';

// Brings the rules that a yes added in line with what the task has: all of them go with a task that has
// ended, and else those for a tool or a place that it lost. Work under way keeps the rules that it
// started with, so an open run waits for its own end.
export async function writeRulesSettled(
  tx: WriteTx<TasksScope>,
  parts: Pick<TaskParts, 'options'>,
  taskID: string,
): Promise<void> {
  const rules = parts.options.rules;

  const runs = await readOpenRuns(tx, taskID);

  if (rules === null || runs.length > 0) {
    return;
  }

  const task = await readTask(tx, taskID);

  const subject = { type: TASK_SUBJECT_TYPE, id: taskID };

  if (task?.state !== 'open') {
    await rules.takeBack(tx.wired, subject);

    return;
  }

  const whole = await readWholeTask(tx, task);

  const definition = whole.definition;

  await rules.trim(tx.wired, subject, {
    // A tool whose server is away stays the task's, so its rule stays too.
    operations: pickKeptOperations(
      readTaskTools(parts),
      definition.actions,
      pickGivenChoice(definition, parts.options.settingTools),
    ),
    places: definition.places,
  });
}
