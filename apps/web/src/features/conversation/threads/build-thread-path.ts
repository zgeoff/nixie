import { CONVERSATION_THREAD_ID } from '../../../system/timeline/constants.ts';

export function buildThreadPath(threadID: string): string {
  return threadID === CONVERSATION_THREAD_ID ? '/' : `/threads/${encodeURIComponent(threadID)}`;
}
