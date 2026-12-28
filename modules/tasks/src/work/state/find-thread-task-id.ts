import { toThreadID } from '../../to-thread-id.ts';
import { toTaskID } from './to-task-id.ts';

// The task that a thread works for, or null for a thread of anything else.
export function findThreadTaskID(threadID: string): string | null {
  return threadID.startsWith(toThreadID('')) ? toTaskID(threadID) : null;
}
