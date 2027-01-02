import type { ThreadID } from '../types.ts';

export function buildThreadPath(threadID: ThreadID): string {
  return `/threads/${encodeURIComponent(threadID)}`;
}
