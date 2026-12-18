import type { Deferred, WorkerContext, WriteTx } from '@heynixie/kernel';
import { RUN_SUBJECT_TYPE, TASK_SUBJECT_TYPE } from '../constants.ts';
import type { LiveTurns } from '../thread/build-live-turns.ts';
import { toThreadID } from '../to-thread-id.ts';
import type { TasksScope, TranscriptEraser } from '../types.ts';

export interface CleanupPorts {
  readonly runtime: Deferred<TranscriptEraser>;
  readonly turns: LiveTurns;
}

const CLEANUP_BATCH = 20;

// Erases the transcript of each ended task, and records that it did in the same transaction, so a
// kill leaves the cleanup for the worker's next round and never half done. The task's own record,
// its report included, stays until the owner forgets the task.
export async function runTaskCleanup(
  context: WorkerContext<TasksScope>,
  ports: CleanupPorts,
): Promise<void> {
  await context.write(async (tx) => {
    const ended = await tx.db
      .selectFrom('tasks_items')
      .select('task_id')
      .where('state', 'not in', ['running', 'idle', 'limited'])
      .where('cleaned', '=', 0)
      .orderBy('ended_at_ms')
      .orderBy('task_id')
      .limit(CLEANUP_BATCH)
      .execute();

    for (const row of ended) {
      await ports.runtime.get().eraseTranscript(tx.wired, toThreadID(row.task_id));

      await tx.append({
        kind: 'tasks.cleaned',
        subject: { type: TASK_SUBJECT_TYPE, id: row.task_id },
      });
    }

    await writeForgetSweep(tx, ports);
  });
}

// Erases the thread of each task forgotten while a turn of it ran, as often as cleanup runs, and
// lets the marker go once no turn can write there again: that turn ended, or ran in a process that
// has since stopped.
async function writeForgetSweep(tx: WriteTx<TasksScope>, ports: CleanupPorts): Promise<void> {
  const forgets = await tx.db
    .selectFrom('tasks_forgets')
    .selectAll()
    .orderBy('forgotten_at_ms')
    .orderBy('task_id')
    .limit(CLEANUP_BATCH)
    .execute();

  for (const row of forgets) {
    await ports.runtime.get().eraseTranscript(tx.wired, toThreadID(row.task_id));

    if (row.ready === 1 || row.boot_id !== ports.turns.bootID) {
      await tx.append({
        kind: 'tasks.forget-settled',
        subject: { type: RUN_SUBJECT_TYPE, id: row.run_id },
        clear: { taskID: row.task_id },
      });
    }
  }
}
