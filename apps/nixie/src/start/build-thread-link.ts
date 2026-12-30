import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';

// The page of a thread in the web app, which shows the conversation on its first page.
export function buildThreadLink(threadID: string): string {
  return threadID === CONVERSATION_THREAD_ID ? '/' : `/threads/${encodeURIComponent(threadID)}`;
}
