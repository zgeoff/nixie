import type { WriteTx } from '@heynixie/kernel';
import { TASK_SUBJECT_TYPE } from '../../constants.ts';
import type { TasksScope } from '../../types.ts';
import { pickGivenChoice } from '../choice/pick-given-choice.ts';
import { pickKeptOperations } from '../choice/pick-kept-operations.ts';
import { readTaskTools } from '../read-task-tools.ts';
import { parseDefinition } from '../state/parse-definition.ts';
import { readOpenRuns } from '../state/read-open-runs.ts';
import { readTask } from '../state/read-task.ts';
import { readWholeTask } from '../state/read-whole-task.ts';
import type { TaskDefinition } from '../state/stored-definition.ts';
import type { TaskParts } from '../types.ts';

// Brings the rules that a yes added in line with what the task has: all of them go with a task that has
// ended, and else those for a tool or a place that it lost. Work under way keeps the rules that it
// started with, so an open run waits for its own end.
export async function writeRulesSettled(
  tx: WriteTx<TasksScope>,
  parts: Pick<TaskParts, 'options'>,
  taskID: string,
  openedSeq?: number,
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

  const tools = readTaskTools(parts);

  const pickOperations = (definition: TaskDefinition) =>
    pickKeptOperations(
      tools,
      definition.actions,
      pickGivenChoice(definition, parts.options.settingTools),
    );

  const changes =
    openedSeq === undefined
      ? []
      : await tx.db
          .selectFrom('tasks_changes')
          .select(['seq', 'before_definition'])
          .where('task_id', '=', taskID)
          .where('kind', '=', 'changed')
          .where('seq', '>', openedSeq)
          .orderBy('seq')
          .execute();

  // Each intermediate definition stands from one change until the next, which stores it.
  const history = changes.flatMap((change, index) => {
    const next = changes[index + 1];

    return next === undefined || next.before_definition === null
      ? []
      : [[change.seq, pickOperations(parseDefinition(next.before_definition))] as const];
  });

  await rules.trim(
    tx.wired,
    subject,
    { operations: pickOperations(whole.definition), places: whole.definition.places },
    history,
  );
}
