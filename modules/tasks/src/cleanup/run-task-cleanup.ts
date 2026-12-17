import type { WorkContext, WriteTx } from '@heynixie/core';
import { FORGET_SUBJECT_TYPE, TASK_SUBJECT_TYPE } from '../constants.ts';
import type { LiveTurns } from '../thread/build-live-turns.ts';
import { toThreadID } from '../to-thread-id.ts';
import type { EraseTranscript } from '../types.ts';

export interface CleanupPorts {
  readonly eraseTranscript: EraseTranscript;
  readonly turns: LiveTurns;
}

const CLEANUP_BATCH = 20;

// Erases the transcript of each ended task, and records that it did in the same transaction, so a
// kill leaves the work for the next pass and never half done. The task's own record, its report
// included, stays until the owner forgets the task.
export function runTaskCleanup(ctx: WorkContext, ports: CleanupPorts): void {
  ctx.transaction((tx) => {
    const ended = tx.all(
      `SELECT task_id FROM tasks_items WHERE state NOT IN ('running', 'idle') AND cleaned = 0
        ORDER BY ended_at_ms, task_id LIMIT ?`,
      CLEANUP_BATCH,
    );

    for (const row of ended) {
      const taskID = row['task_id'];

      if (typeof taskID !== 'string') {
        continue;
      }

      ports.eraseTranscript(tx, toThreadID(taskID));

      tx.append({
        kind: 'tasks.cleaned',
        subject: { type: TASK_SUBJECT_TYPE, id: taskID },
        payload: {},
      });
    }

    writeForgetSweep(tx, ports);
  });
}

// Erases the thread of each task forgotten while a turn of it ran, as often as cleanup runs, and
// lets the marker go once no turn can write there again: that turn ended, or ran in a process that
// has since stopped.
function writeForgetSweep(tx: WriteTx, ports: CleanupPorts): void {
  const forgets = tx.all(
    'SELECT task_id, boot_id, ready FROM tasks_forgets ORDER BY forgotten_at_ms, task_id LIMIT ?',
    CLEANUP_BATCH,
  );

  for (const row of forgets) {
    const taskID = row['task_id'];

    if (typeof taskID !== 'string') {
      continue;
    }

    ports.eraseTranscript(tx, toThreadID(taskID));

    if (row['ready'] === 1 || row['boot_id'] !== ports.turns.bootID) {
      tx.append({
        kind: 'tasks.forget-settled',
        subject: { type: FORGET_SUBJECT_TYPE, id: taskID },
        payload: {},
      });
    }
  }
}
