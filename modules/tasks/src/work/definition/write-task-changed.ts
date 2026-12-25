import type { SubjectRef, WriteTx } from '@heynixie/kernel';
import { TASK_SUBJECT_TYPE } from '../../constants.ts';
import { toSubjectID } from '../../to-subject-id.ts';
import type { TasksScope } from '../../types.ts';
import { writeModelsTaken } from '../runs/write-models-taken.ts';
import { writePricesFound } from '../runs/write-prices-found.ts';
import { readBriefStarter } from '../started/read-brief-starter.ts';
import { writeTaskWait } from '../triggers/write-task-wait.ts';
import type { TaskItem, TaskParts, WholeTask } from '../types.ts';
import { writeDefinitionChanged } from './write-definition-changed.ts';
import type { DefinitionChange } from './write-definition-changed.ts';

export interface TaskChange extends DefinitionChange {
  readonly task: WholeTask;
  readonly isWaitSet: boolean;
  readonly isBriefNew: boolean;

  // The cause of the action that asked for it.
  readonly cause: readonly SubjectRef[];
}

export type TaskChanged =
  | { readonly kind: 'changed'; readonly task: TaskItem }
  | { readonly kind: 'refused'; readonly sentence: string };

// Changes a task that has not ended: keeps what it has from then on, sets or stops its wait, and tells
// its thread a new brief.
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

  // An ongoing task reads its new brief as a message. Any other has it from its next start.
  if (change.isBriefNew && task.thread_id !== null) {
    await writeNewBrief(tx, parts, task, { threadID: task.thread_id, text: change.words.brief });
  }

  if (before.definition.model !== task.definition.model) {
    await writeModelsTaken(tx, parts);
    await writePricesFound(tx, parts);

    // An ongoing task works on with its own model, so a turn that waits for one looks again.
    if (task.thread_id !== null) {
      await parts.work.lookAgain(tx.wired, task.thread_id);
    }
  }

  return { kind: 'changed', task };
}

interface NewBrief {
  readonly threadID: string;
  readonly text: string;
}

// An undo can put back the brief that another task wrote, which then reads as that task's again.
async function writeNewBrief(
  tx: WriteTx<TasksScope>,
  parts: TaskParts,
  task: TaskItem,
  brief: NewBrief,
): Promise<void> {
  const text = brief.text;

  const delivery = {
    key: `brief/${task.definition_event_id}`,
    copies: [{ type: TASK_SUBJECT_TYPE, id: task.task_id }],
    wake: false,
  };

  const starter = await readBriefStarter(tx, task, text);

  if (starter === null) {
    await parts.messages.deliver(tx.wired, brief.threadID, 'newBrief', {
      ...delivery,
      value: { text },
    });

    return;
  }

  await parts.messages.deliver(tx.wired, brief.threadID, 'startedNewBrief', {
    ...delivery,
    value: { starterID: toSubjectID(starter, TASK_SUBJECT_TYPE), text },
  });
}
