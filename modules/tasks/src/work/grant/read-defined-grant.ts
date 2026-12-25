import type { ReadTx } from '@heynixie/kernel';
import { RUN_SUBJECT_TYPE, TASK_SUBJECT_TYPE } from '../../constants.ts';
import type { TasksScope } from '../../types.ts';
import { pickActionNames } from '../choice/pick-action-names.ts';
import { pickGivenOperations } from '../choice/pick-given-operations.ts';
import { readAccounts } from '../choice/read-accounts.ts';
import { readTaskTools } from '../read-task-tools.ts';
import { readTaskName } from '../state/read-task-name.ts';
import type { TaskDefinition } from '../state/stored-definition.ts';
import type { TaskGrant, TaskItem, TaskParts } from '../types.ts';
import { collectGrantSettings } from './collect-grant-settings.ts';

interface Granted {
  // What the task would have.
  readonly definition: TaskDefinition;

  // What the user agreed to already, or null for a first card.
  readonly agreed: TaskDefinition | null;
}

// What rules for a task would cover, as its card shows it.
export async function readDefinedGrant(
  tx: ReadTx<TasksScope>,
  parts: Pick<TaskParts, 'options'>,
  task: TaskItem,
  granted: Granted,
): Promise<TaskGrant> {
  const definition = granted.definition;
  const agreed = granted.agreed;

  const accounts = await readAccounts(tx, parts);

  const tools = readTaskTools(parts);

  const toOperations = (one: TaskDefinition) => {
    const names = pickActionNames(one);

    return names === null ? [] : pickGivenOperations(tools, names);
  };

  return {
    name: await readTaskName(tx, task),
    task: { type: TASK_SUBJECT_TYPE, id: task.task_id },
    runType: RUN_SUBJECT_TYPE,
    operations: toOperations(definition),
    places: definition.places,
    startsLater: task.is_ongoing === 1 || definition.startsOn !== null,
    settings: collectGrantSettings(agreed, definition, accounts),
    agreed:
      agreed === null ? null : { operations: toOperations(agreed), places: [...agreed.places] },
  };
}
