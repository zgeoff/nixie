import type { WorkerContext, WriteTx } from '@heynixie/kernel';
import { RUN_SUBJECT_TYPE, TASK_SUBJECT_TYPE } from '../../constants.ts';
import type { TasksScope } from '../../types.ts';
import { TASK_KINDS } from '../constants.ts';
import type { TaskParts } from '../types.ts';

const CLEANUP_BATCH = 20;

// Erases what the model read on each thread that has ended: a one-off's with its run, and an ongoing
// task's with the task. It records that in the same transaction, so a kill leaves the thread for the
// next round. The task's own record, its report included, stays until the user forgets the task.
export async function runTranscriptCleanup(
  context: WorkerContext<TasksScope>,
  parts: Pick<TaskParts, 'work'>,
  writeRecovered: (tx: WriteTx<TasksScope>, limit: number) => Promise<void>,
): Promise<void> {
  await context.write(async (tx) => {
    await writeRecovered(tx, CLEANUP_BATCH);

    const queued = await tx.db
      .selectFrom('tasks_transcript_cleanup')
      .select(['thread_id', 'run_id'])
      .limit(CLEANUP_BATCH)
      .execute();

    for (const thread of queued) {
      await parts.work.eraseTranscript(tx.wired, thread.thread_id);

      await tx.append({
        kind: TASK_KINDS.transcriptErased,
        subject: { type: RUN_SUBJECT_TYPE, id: thread.run_id },
        clear: { threadID: thread.thread_id },
      });
    }

    const ended = await tx.db
      .selectFrom('tasks_runs as run')
      .innerJoin('tasks_tasks as task', 'task.task_id', 'run.task_id')
      .select(['run.thread_id', 'run.task_id'])
      .where('run.is_transcript_erased', '=', 0)
      .where('run.state', '!=', 'open')
      .where((eb) =>
        eb.or([
          eb('task.is_ongoing', '=', 0),
          eb('task.state', '!=', 'open'),

          // An ongoing task that came back works on a new thread.
          eb('task.thread_id', '!=', eb.ref('run.thread_id')),
        ]),
      )
      .groupBy(['run.thread_id', 'run.task_id'])
      .orderBy((eb) => eb.fn.min('run.opened_seq'))
      .limit(CLEANUP_BATCH - queued.length)
      .execute();

    for (const thread of ended) {
      await parts.work.eraseTranscript(tx.wired, thread.thread_id);

      await tx.append({
        kind: TASK_KINDS.transcriptErased,
        subject: { type: TASK_SUBJECT_TYPE, id: thread.task_id },
        clear: { threadID: thread.thread_id },
      });
    }
  });
}
