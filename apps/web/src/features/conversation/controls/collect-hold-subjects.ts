import type { InboxID } from '../../../system/types.ts';

// What a pause of the thread holds, and what a resume lets go: the thread and the inbox of each agent
// in it. An inbox from before threads doesn't name its thread as a cause.
export function collectHoldSubjects(
  threadID: string,
  inboxIDs: readonly InboxID[],
): readonly { type: string; id: string }[] {
  return [
    { type: 'conversation.thread', id: threadID },
    ...inboxIDs.map((id) => ({ type: 'threads.thread', id })),
  ];
}
