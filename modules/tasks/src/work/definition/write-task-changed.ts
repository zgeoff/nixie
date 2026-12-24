import type { ApplyTx } from '@heynixie/kernel';
import type { z } from 'zod';
import { TASK_SUBJECT_TYPE } from '../../constants.ts';
import type { TasksScope } from '../../types.ts';
import { readOfferedRules } from '../grant/read-offered-rules.ts';
import type { offeredRules } from '../grant/read-offered-rules.ts';
import { writePricesFound } from '../runs/write-prices-found.ts';
import { readOpenRuns } from '../state/read-open-runs.ts';
import { readRunModel } from '../state/read-run-model.ts';
import { writeTaskWait } from '../triggers/write-task-wait.ts';
import type { TaskItem, TaskParts } from '../types.ts';
import { isWidened } from './is-widened.ts';
import { writeDefinitionChanged } from './write-definition-changed.ts';
import type { DefinitionChange } from './write-definition-changed.ts';

export interface TaskChange extends DefinitionChange {
  readonly task: TaskItem;
  readonly isWaitSet: boolean;
  readonly isBriefNew: boolean;
}

export type TaskChanged =
  | {
      readonly kind: 'changed';
      readonly firstAtMs: number | null;
      readonly rules: z.infer<typeof offeredRules> | null;
    }
  | { readonly kind: 'refused'; readonly sentence: string };

// Changes a task that has not ended: keeps what it has now, sets or stops its wait, tells an ongoing one
// its new brief, and takes back the rules that a yes added when it gets more than they were for.
export async function writeTaskChanged(
  tx: ApplyTx<TasksScope, never>,
  parts: TaskParts,
  change: TaskChange,
): Promise<TaskChanged> {
  const before = change.task;

  const task = await writeDefinitionChanged(tx, before, change);

  const taskID = task.task_id;
  const when = change.words.when;

  if (when === null && before.definition.startsOn !== null) {
    await parts.waits.stop(tx.wired, taskID);
  }

  const refused =
    when !== null && change.isWaitSet ? await writeTaskWait(tx, parts, task, when) : null;

  if (refused !== null) {
    return { kind: 'refused', sentence: refused };
  }

  if (task.thread_id !== null && change.isBriefNew) {
    await parts.messages.deliver(tx.wired, task.thread_id, 'newBrief', {
      key: `brief/${task.definition_event_id}`,
      value: { text: change.words.brief },
      copies: [{ type: TASK_SUBJECT_TYPE, id: taskID }],
      wake: false,
    });
  }

  if (before.definition.model !== task.definition.model) {
    await writeModelTaken(tx, parts, task);
  }

  if (isWidened(before.definition, task.definition)) {
    await parts.options.rules?.takeBack(tx.wired, { type: TASK_SUBJECT_TYPE, id: taskID });
  }

  const wait = await parts.waits.read(tx.wired, taskID);

  return {
    kind: 'changed',
    firstAtMs: wait?.nextAtMs ?? null,
    rules: await readOfferedRules(tx, parts, task),
  };
}

// Lets a run that waits for its model go on with the new one, where the new one is what it works on now.
async function writeModelTaken(
  tx: ApplyTx<TasksScope, never>,
  parts: TaskParts,
  task: TaskItem,
): Promise<void> {
  for (const run of await readOpenRuns(tx, task.task_id)) {
    const model = await readRunModel(tx, parts, run.thread_id);

    if (model === task.definition.model) {
      await parts.work.lookAgain(tx.wired, run.thread_id);
    }
  }

  await writePricesFound(tx, parts);
}
