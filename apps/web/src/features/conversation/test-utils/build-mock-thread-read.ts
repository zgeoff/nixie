import type { ThreadRead } from '../threads/types.ts';

// The conversation as conversation.read-thread answers it: one agent takes part, and no older page is
// left to read.
export function buildMockThreadRead(overrides: Partial<ThreadRead> = {}): ThreadRead {
  return {
    thread: {
      threadID: 'conversation',
      subject: 'Conversation',
      heartbeatMinutes: null,
      membershipVersion: 1,
      participants: [
        {
          threadID: 'conversation',
          inboxID: 'conversation',
          agentID: 'agent-larch',
          membershipID: 'member-larch',
          model: null,
        },
      ],
    },
    messages: [],
    next: null,
    ...overrides,
  };
}
