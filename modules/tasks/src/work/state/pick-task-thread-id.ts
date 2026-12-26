import { toThreadID } from '../../to-thread-id.ts';

// The thread under the task's own ID, for the thread of one run of a one-off, or null for any other
// thread. No run of a one-off uses it, so it holds only what an import gave the task.
export function pickTaskThreadID(threadID: string): string | null {
  const [area, taskID, onceID] = threadID.split('/');

  return area === 'tasks' && taskID !== undefined && onceID !== undefined
    ? toThreadID(taskID)
    : null;
}
