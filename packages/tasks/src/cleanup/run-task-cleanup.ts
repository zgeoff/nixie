import type { WorkContext } from '@heynixie/core';
import { TASK_SUBJECT_TYPE } from '../constants.ts';
import { toThreadID } from '../to-thread-id.ts';
import type { EraseTranscript } from '../types.ts';

const CLEANUP_BATCH = 20;

// Erases the transcript of each ended task, and records that it did in the same transaction, so a
// kill leaves the work for the next pass and never half done. The task's own record, its report
// included, stays until the owner forgets the task.
export function runTaskCleanup(ctx: WorkContext, eraseTranscript: EraseTranscript): void {
  ctx.transaction((tx) => {
    const ended = tx.all(
      `SELECT task_id FROM tasks_items WHERE state != 'running' AND cleaned = 0
        ORDER BY ended_at_ms, task_id LIMIT ?`,
      CLEANUP_BATCH,
    );

    for (const row of ended) {
      const taskID = row['task_id'];

      if (typeof taskID !== 'string') {
        continue;
      }

      eraseTranscript(tx, toThreadID(taskID));

      tx.append({
        kind: 'tasks.cleaned',
        subject: { type: TASK_SUBJECT_TYPE, id: taskID },
        payload: {},
      });
    }
  });
}
