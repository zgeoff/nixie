import type { ThreadID } from '../types.ts';
import { buildThreadPath } from './build-thread-path.ts';

// What '/' opens: the thread last open on this device, else the newest one, else a new thread.
export function pickHomePath(last: ThreadID | null, newest: ThreadID | null): string {
  const threadID = last ?? newest;

  return threadID === null ? '/threads/new' : buildThreadPath(threadID);
}
