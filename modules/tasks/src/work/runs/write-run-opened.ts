import type { WriteTx } from '@heynixie/kernel';
import { RUN_SUBJECT_TYPE } from '../../constants.ts';
import type { TasksScope } from '../../types.ts';
import { TASK_KINDS } from '../constants.ts';
import type { StartedBy, TaskItem, TaskParts } from '../types.ts';
import { writeRunBegun } from './write-run-begun.ts';
import { writeToolsGone } from './write-tools-gone.ts';

interface RunStart {
  readonly threadID: string;

  // null for a run that a message or the task's own making starts.
  readonly startedBy: StartedBy | null;
}

// Begins the task's next run on its thread, with what the task was given, and returns the run's ID.
export async function writeRunOpened(
  tx: WriteTx<TasksScope>,
  parts: TaskParts,
  task: TaskItem,
  start: RunStart,
): Promise<string> {
  const threadID = start.threadID;
  const run = tx.newSubject(RUN_SUBJECT_TYPE);

  const tools = await writeRunBegun(tx, parts, task, { run, threadID });

  await tx.append({
    kind: TASK_KINDS.runOpened,
    subject: run,
    clear: {
      taskID: task.task_id,
      threadID,
      startedBy: start.startedBy === null ? null : { ...start.startedBy },
    },
  });

  await writeToolsGone(tx, parts, task, { runID: run.id, threadID, tools });

  return run.id;
}
