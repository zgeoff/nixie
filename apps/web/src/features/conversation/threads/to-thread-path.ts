import { CONVERSATION_THREAD_ID } from '../../../system/timeline/constants.ts';

// The page of a thread. The main conversation keeps its own, under the alias that names it.
export function toThreadPath(threadID: string): string {
  return threadID === CONVERSATION_THREAD_ID ? '/' : `/threads/${encodeURIComponent(threadID)}`;
}
