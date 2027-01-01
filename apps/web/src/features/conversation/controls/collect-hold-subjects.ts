import { CONVERSATION_THREAD_ID } from '../../../system/timeline/constants.ts';

// What a pause of the thread holds, and what a resume lets go. An existing installation may hold the
// conversation by the inbox it began with, so the conversation has that second subject too.
export function collectHoldSubjects(threadID: string): readonly { type: string; id: string }[] {
  const thread = { type: 'conversation.thread', id: threadID };

  return threadID === CONVERSATION_THREAD_ID
    ? [thread, { type: 'threads.thread', id: threadID }]
    : [thread];
}
