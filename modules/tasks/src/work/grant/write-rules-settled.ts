import type { WriteTx } from '@heynixie/kernel';
import { TASK_SUBJECT_TYPE } from '../../constants.ts';
import type { TasksScope } from '../../types.ts';
import { pickKeptOperations } from '../choice/pick-kept-operations.ts';
import { readTaskTools } from '../read-task-tools.ts';
import { readTask } from '../state/read-task.ts';
import type { TaskParts } from '../types.ts';
import { probeFamilyAtWork } from './probe-family-at-work.ts';
import { readAncestorIDs } from './read-ancestor-ids.ts';
import { readDefinedGrant } from './read-defined-grant.ts';

// Brings the rules that a yes added in line with what the task, and each task above it, has now: all of
// them go with a task that has ended, and else those for a tool or a place that it lost. Work under way
// keeps the rules it started with, so a task waits for its own open run and for each one below it.
export async function writeRulesSettled(
  tx: WriteTx<TasksScope>,
  parts: Pick<TaskParts, 'options'>,
  taskID: string,
): Promise<void> {
  const rules = parts.options.rules;

  if (rules === undefined) {
    return;
  }

  const above = await readAncestorIDs(tx, taskID);

  for (const id of [taskID, ...above]) {
    const isAtWork = await probeFamilyAtWork(tx, id);

    if (isAtWork) {
      return;
    }

    const task = await readTask(tx, id);

    if (task?.state !== 'open') {
      await rules.takeBack(tx.wired, { type: TASK_SUBJECT_TYPE, id });
    } else if (task.card === 'yes') {
      const grant = await readDefinedGrant(tx, parts, task, {
        definition: task.definition,
        agreed: null,
      });

      // A tool whose server is away stays the task's, so its rule stays too.
      const operations = pickKeptOperations(readTaskTools(parts), task.definition.actions ?? []);

      await rules.trim(tx.wired, { ...grant, operations });
    }
  }
}
