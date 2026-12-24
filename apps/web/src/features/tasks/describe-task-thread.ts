import type { Origin, ReadAct, SourceThread } from '../../system/modules/types.ts';
import { formatTaskSubject } from './format-task-subject.ts';
import { toPlaceHash } from './to-place-hash.ts';

// The page of the task that runs the thread. null for any other thread, and for a forgotten task.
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
        to: `/tasks/${taskID}`,
        ...(thread.atMs === null ? {} : { hash: toPlaceHash(thread.atMs) }),
      };
}
