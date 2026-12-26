import type { ApplyTx } from '@heynixie/kernel';
import { findAskingThread } from '@heynixie/threads';
import { RUN_SUBJECT_TYPE } from '../constants.ts';
import type { TasksScope } from '../types.ts';
import { writeAskedEnded } from './asks/write-asked-ended.ts';
import { TASK_KINDS } from './constants.ts';
import { writeStarterTold } from './started/write-starter-told.ts';
import { readOpenRuns } from './state/read-open-runs.ts';
import { readTaskName } from './state/read-task-name.ts';
import type { TaskItem, TaskParts } from './types.ts';
import { writeTaskEnded } from './write-task-ended.ts';

// What the task that started this one hears of the stop, or null when it stopped the task itself.
type StopTold = 'stopped' | 'forgotten' | null;

// Calls off each run of the task with what it asked, ends its threads and stops its wait. The tasks that
// it started go on.
export async function writeTaskStopped(
  tx: ApplyTx<TasksScope, never>,
  parts: TaskParts,
  task: TaskItem,
  told: StopTold,
): Promise<void> {
  const runs = await readOpenRuns(tx, task.task_id);

  for (const run of runs) {
    const turn = await parts.work.readTurnState(tx.wired, run.thread_id);

    // The stop cuts the request that is out, and nixie never learns what that one cost. A summary counts
    // no turn, as when it ends by itself.
    if (turn === 'asking' || turn === 'summing-up') {
      await tx.append({
        kind: TASK_KINDS.metered,
        subject: { type: RUN_SUBJECT_TYPE, id: run.run_id },
        clear: { turns: turn === 'asking' ? 1 : 0, dollars: null },
      });
    }

    await tx.append({
      kind: TASK_KINDS.runEnded,
      subject: { type: RUN_SUBJECT_TYPE, id: run.run_id },
      clear: { outcome: 'stopped' },
    });

    await parts.work.stop(tx.wired, run.thread_id, { leave: 'ended' });
  }

  // An ongoing task that rests between runs still has its thread.
  if (task.thread_id !== null && runs.length === 0) {
    await parts.work.finish(tx.wired, task.thread_id, { leave: 'ended' });
  }

  // First, because it closes what the starter asked, so the starter hears of the stop once.
  if (told !== null) {
    await writeStarterTold(tx, parts, task, {
      key: `stopped/${task.task_id}/${tx.newID()}`,
      news: {
        kind: 'ended',
        name: told === 'forgotten' ? null : await readTaskName(tx, task),
        state: told,
        reason: null,
      },
      run: task.started_by === null ? (runs[0] ?? null) : null,
      wake: task.definition.report === 'wake',
    });
  }

  await writeAskedEnded(tx, parts, task.task_id, {
    state: told ?? 'stopped',
    stopperThreadID: findAskingThread(tx.action.cause),
  });

  await writeTaskEnded(tx, parts, task.task_id, 'stopped');
}
