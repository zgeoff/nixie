import type { AskedThread, ReadAct, ThreadOrigin } from '../../system/modules/types.ts';
import { nameTaskSubject } from './name-task-subject.ts';

// The task that a thread works for. null for any other thread.
export async function describeTaskThread(
  asked: Pick<AskedThread, 'threadID'>,
  read: ReadAct,
): Promise<ThreadOrigin | null> {
  const [area, taskID] = asked.threadID.split('/');

  if (area !== 'tasks' || taskID === undefined) {
    return null;
  }

  const label = await nameTaskSubject({ type: 'tasks.task', id: taskID }, read);

  return { label, to: `/tasks/${encodeURIComponent(taskID)}` };
}
