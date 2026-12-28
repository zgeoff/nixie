import type { WriteTx } from '@heynixie/kernel';
import { TASK_SUBJECT_TYPE } from '../../constants.ts';
import type { TasksScope } from '../../types.ts';
import { pickGivenChoice } from '../choice/pick-given-choice.ts';
import { pickKeptOperations } from '../choice/pick-kept-operations.ts';
import { readTaskTools } from '../read-task-tools.ts';
import { readOpenRuns } from '../state/read-open-runs.ts';
import { readTask } from '../state/read-task.ts';
import { readWholeTask } from '../state/read-whole-task.ts';
import type { TaskDefinition } from '../state/stored-definition.ts';
import type { TaskParts } from '../types.ts';
import { collectGrantHistory } from './collect-grant-history.ts';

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

  // Each change stores the previous definition. Its places stay sealed in the event that set it.
  const intermediate =
    openedSeq === undefined
      ? []
      : await tx.db
          .selectFrom('tasks_changes as later')
          .innerJoin('tasks_changes as prior', 'prior.change_id', 'later.before_event_id')
          .select(['prior.seq', 'prior.definition_event_id', 'later.before_definition'])
          .where('later.task_id', '=', taskID)
          .where('later.kind', '=', 'changed')
          .where('later.seq', '>', openedSeq)
          .where('prior.seq', '>', openedSeq)
          .orderBy('prior.seq')
          .execute();

  const payloads = await tx.readPayloads(intermediate.map((change) => change.definition_event_id));

  const history = collectGrantHistory(intermediate, payloads, pickOperations);

  await rules.trim(
    tx.wired,
    subject,
    { operations: pickOperations(whole.definition), places: whole.definition.places },
    history,
  );
}
