import { CONVERSATION_THREAD_ID } from '../../../system/timeline/constants.ts';
import type { ThreadID } from '../types.ts';

export function buildThreadPath(threadID: ThreadID): string {
  return threadID === CONVERSATION_THREAD_ID ? '/' : `/threads/${encodeURIComponent(threadID)}`;
}
