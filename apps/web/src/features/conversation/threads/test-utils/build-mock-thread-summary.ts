import type { ThreadSummary } from '../types.ts';

// A thread as conversation.find answers it: a check at work, started by its first message.
export function buildMockThreadSummary(overrides: Partial<ThreadSummary> = {}): ThreadSummary {
  return {
    threadID: 'thread-1',
    subject: 'Ferry fares',
    state: 'active',
    startMessageID: 'msg-start',
    ...overrides,
  };
}
