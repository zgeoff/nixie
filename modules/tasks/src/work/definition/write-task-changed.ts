import type { SubjectRef, WriteTx } from '@heynixie/kernel';
import { TASK_SUBJECT_TYPE } from '../../constants.ts';
import type { TasksScope } from '../../types.ts';
import { writeModelsTaken } from '../runs/write-models-taken.ts';
import { writePricesFound } from '../runs/write-prices-found.ts';
import { readOpenRuns } from '../state/read-open-runs.ts';
import { writeTaskWait } from '../triggers/write-task-wait.ts';
import type { TaskItem, TaskParts } from '../types.ts';
import { writeDefinitionChanged } from './write-definition-changed.ts';
import type { DefinitionChange } from './write-definition-changed.ts';

export interface TaskChange extends DefinitionChange {
  readonly task: TaskItem;
  readonly isWaitSet: boolean;
  readonly isBriefNew: boolean;

  // The cause of the action that asked for it.
  readonly cause: readonly SubjectRef[];
}

export type TaskChanged =
  | { readonly kind: 'changed'; readonly task: TaskItem }
  | { readonly kind: 'refused'; readonly sentence: string };

// Changes a task that has not ended: keeps what it has now, sets or stops its wait, and tells its thread
// a new brief.
export async function writeTaskChanged(
  tx: WriteTx<TasksScope>,
  parts: TaskParts,
  change: TaskChange,
): Promise<TaskChanged> {
  const before = change.task;

  const task = await writeDefinitionChanged(tx, before, change);

  const when = change.words.when;

  if (when === null && before.definition.startsOn !== null) {
    await parts.waits.stop(tx.wired, task.task_id);
  }

  const refused =
    when !== null && change.isWaitSet
      ? await writeTaskWait(tx, parts, task, { when, cause: change.cause })
      : null;

  if (refused !== null) {
    return { kind: 'refused', sentence: refused };
  }

  if (change.isBriefNew) {
    await writeBriefTold(tx, parts, task, change.words.brief);
  }

  if (before.definition.model !== task.definition.model) {
    await writeModelsTaken(tx, parts);
    await writePricesFound(tx, parts);
  }

  // An ongoing task works on with its own model, so a turn that waits for one looks again.
  if (before.definition.model !== task.definition.model && task.thread_id !== null) {
    await parts.work.lookAgain(tx.wired, task.thread_id);
  }

  return { kind: 'changed', task };
}

// An ongoing task reads its new brief as a message. So does a start of a one-off that waits for the
// user's answer to the card, because it works by what the task has then.
async function writeBriefTold(
  tx: WriteTx<TasksScope>,
  parts: TaskParts,
  task: TaskItem,
  brief: string,
): Promise<void> {
  const runs = await readOpenRuns(tx, task.task_id);

  const threadID = task.thread_id ?? runs.find((run) => run.is_card_held === 1)?.thread_id ?? null;

  if (threadID !== null) {
    await parts.messages.deliver(tx.wired, threadID, 'newBrief', {
      key: `brief/${task.definition_event_id}`,
      value: { text: brief },
      copies: [{ type: TASK_SUBJECT_TYPE, id: task.task_id }],
      wake: false,
    });
  }
}
