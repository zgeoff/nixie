import { toThreadID } from '../../to-thread-id.ts';

// An ongoing task has one thread. Each run of a one-off has a thread of its own under it.
export function toTaskThreadID(taskID: string, onceID: string | null): string {
  return onceID === null ? toThreadID(taskID) : `${toThreadID(taskID)}/${onceID}`;
}
