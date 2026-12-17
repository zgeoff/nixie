import { collectCauseThreads } from '@heynixie/agent';
import type { LateNotice, ReadTx } from '@heynixie/kernel';
import { readTaskRow } from '../state/read-task-row.ts';
import { toThreadID } from '../to-thread-id.ts';
import type { TasksScope } from '../types.ts';

const TASK_THREAD_PREFIX = 'tasks/';

// The thread that hears a late outcome of a task's call: the task itself while it runs or rests
// between a job's runs, else the thread that started it, and so on up the starters. null when the
// cause names no task thread, so another feature's resolver answers.
export async function readNoticeThread(
  tx: ReadTx<TasksScope>,
  notice: LateNotice,
): Promise<string | null> {
  const first = collectCauseThreads(notice.cause).find((threadID) =>
    threadID.startsWith(TASK_THREAD_PREFIX),
  );

  let threadID = first ?? null;

  const seen = new Set<string>();

  while (threadID !== null && threadID.startsWith(TASK_THREAD_PREFIX) && !seen.has(threadID)) {
    seen.add(threadID);

    const row = await readTaskRow(tx, threadID.slice(TASK_THREAD_PREFIX.length));

    if (row === null) {
      return null;
    }

    if (['running', 'limited', 'idle'].includes(row.state)) {
      return toThreadID(row.task_id);
    }

    threadID = row.starter_thread;
  }

  return threadID;
}
