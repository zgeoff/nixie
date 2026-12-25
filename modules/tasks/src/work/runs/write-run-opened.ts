import type { WriteTx } from '@heynixie/kernel';
import { RUN_SUBJECT_TYPE } from '../../constants.ts';
import type { TasksScope } from '../../types.ts';
import { CARD_HOLD_REASON, TASK_KINDS } from '../constants.ts';
import type { StartedBy, TaskItem, TaskParts } from '../types.ts';
import { writeRunBegun } from './write-run-begun.ts';
import { writeStartChecked } from './write-start-checked.ts';
import { writeToolsGone } from './write-tools-gone.ts';

interface RunStart {
  readonly threadID: string;

  // null for a run that a message or the task's own making starts.
  readonly startedBy: StartedBy | null;
}

// Begins the task's next run on its thread, with what the task was given and the limits in force now,
// and returns the run's ID. A dollar limit needs a price, so a run that has one and no price opens held,
// as does any run while the user's limits can't be read, or before the user answers the task's card.
export async function writeRunOpened(
  tx: WriteTx<TasksScope>,
  parts: TaskParts,
  task: TaskItem,
  start: RunStart,
): Promise<string> {
  const threadID = start.threadID;
  const isCardHeld = task.card === 'waiting';
  const run = tx.newSubject(RUN_SUBJECT_TYPE);

  const begun = await writeRunBegun(tx, parts, task, { run, threadID });

  await tx.append({
    kind: TASK_KINDS.runOpened,
    subject: run,
    clear: {
      taskID: task.task_id,
      threadID,
      limits: { ...begun.limits },
      startedBy: start.startedBy === null ? null : { ...start.startedBy },
      isCardHeld,
    },
  });

  if (isCardHeld) {
    await tx.hold(run, CARD_HOLD_REASON);
  }

  await writeToolsGone(tx, parts, task, { runID: run.id, threadID, tools: begun.tools });
  await writeStartChecked(tx, parts, task, { runID: run.id, begun });

  return run.id;
}
