import type { ThreadMessage } from '../threads/types.ts';

// A message as conversation.read-thread answers it: present, from you.
export function buildMockThreadMessage(overrides: Partial<ThreadMessage> = {}): ThreadMessage {
  return {
    messageID: 'msg-1',
    atMs: 1_800_000_000_000,
    author: { kind: 'user' },
    text: 'Hello',
    sourceMessageID: null,
    turnID: null,
    originThreadID: null,
    scheduleID: null,
    replyTo: null,
    recipientMembershipIDs: [],
    ...overrides,
  };
}
