import type { Origin, ReadAct, SourceThread } from '../../system/modules/types.ts';
import { formatTaskSubject } from './format-task-subject.ts';
import { toPlaceHash } from './to-place-hash.ts';

// The page of the task that runs the thread, opened at that thread, because each start of a one-off has
// a thread of its own. null for any other thread, and for a forgotten task.
export async function describeTaskThread(
  thread: SourceThread,
  read: ReadAct,
): Promise<Origin | null> {
  const [area, taskID] = thread.threadID.split('/');

  if (area !== 'tasks' || taskID === undefined) {
    return null;
  }

  const listed = await read('tasks.list', { include: 'all' });

  const name = listed.tasks.find((task) => task.taskID === taskID)?.name ?? null;

  return name === null
    ? null
    : {
        label: formatTaskSubject(name),
        to: `/tasks/${taskID}?thread=${encodeURIComponent(thread.threadID)}`,
        ...(thread.atMs === null ? {} : { hash: toPlaceHash(thread.atMs) }),
      };
}
