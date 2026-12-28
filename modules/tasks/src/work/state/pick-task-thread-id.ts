import { toThreadID } from '../../to-thread-id.ts';

// A one-off run and an ongoing task reopened by undo both have a suffix.
// Only the task record tells which kind of task owns the thread.
export function pickTaskThreadID(threadID: string): string | null {
  const [area, taskID, onceID] = threadID.split('/');

  return area === 'tasks' && taskID !== undefined && onceID !== undefined
    ? toThreadID(taskID)
    : null;
}
