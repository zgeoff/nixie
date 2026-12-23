import type { WriteTx } from '@heynixie/kernel';
import type { Fired } from '@heynixie/threads';
import { RUN_SUBJECT_TYPE, TASK_SUBJECT_TYPE } from '../../constants.ts';
import type { TasksScope } from '../../types.ts';
import { TASK_KINDS } from '../constants.ts';
import { writeOneOffOpened } from '../runs/write-one-off-opened.ts';
import { probeAtWork } from '../state/probe-at-work.ts';
import { readOpenRuns } from '../state/read-open-runs.ts';
import { readTask } from '../state/read-task.ts';
import { toTaskThreadID } from '../state/to-task-thread-id.ts';
import type { TaskParts } from '../types.ts';
import { writeTaskEnded } from '../write-task-ended.ts';
import { pickSkip } from './pick-skip.ts';
import { writeStartMissed } from './write-start-missed.ts';

// Picks the thread that hears what a task waited for. A one-off opens a new one for each firing, unless
// a run of it still works, which hears it then. An ongoing task has its own. A task that the user paused, or that is at its limit, lets the firing
// go by and keeps why.
export async function writeFired(
  tx: WriteTx<TasksScope>,
  parts: TaskParts,
  fired: Fired,
): Promise<string | null | { readonly kind: 'busy' }> {
  const taskID = fired.key;

  const task = await readTask(tx, taskID);

  if (task?.state !== 'open' || task.ending_event_id !== null) {
    return null;
  }

  const runs = await readOpenRuns(tx, taskID);

  const state = await tx.readCauseState([
    { type: TASK_SUBJECT_TYPE, id: taskID },
    ...runs.map((run) => ({ type: RUN_SUBJECT_TYPE, id: run.run_id })),
  ]);

  const reason = pickSkip({
    heldBy: state.held?.scope ?? null,
    isRunning: await probeAtWork(tx, parts, runs),
    whileRunning: fired.whileRunning,
  });

  if (reason === null) {
    const threadID = task.is_ongoing === 1 ? toTaskThreadID(taskID, null) : runs[0]?.thread_id;

    return threadID ?? writeOneOffOpened(tx, parts, task, { wakes: false });
  }

  if (reason === 'busy') {
    return { kind: 'busy' };
  }

  await tx.append({
    kind: TASK_KINDS.skipped,
    subject: { type: TASK_SUBJECT_TYPE, id: taskID },
    clear: { waitID: fired.waitID, reason },
  });

  // Its only time went by, so nothing is left to start it.
  if (fired.isLast && task.is_ongoing === 0 && runs.length === 0) {
    await writeTaskEnded(tx, parts, taskID, 'skipped');
  }

  if (fired.isLast && task.is_ongoing === 1 && reason === 'held') {
    await writeStartMissed(tx, parts, task);
  }

  return null;
}
