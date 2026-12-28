import { buildMockMessage } from '../../test-utils/build-mock-message.ts';
import type { ThreadHistoryPage } from '../types.ts';

// A page of history as conversation.history answers it: the only page of a check at work.
export function buildMockThreadPage(overrides: Partial<ThreadHistoryPage> = {}): ThreadHistoryPage {
  return {
    threadID: 'thread-1',
    subject: 'Ferry fares',
    state: 'active',
    startMessageID: 'msg-1',
    agentID: 'agent-1',
    model: null,
    items: [buildMockMessage({ text: 'Compare the sailings.' })],
    next: null,
    ...overrides,
  };
}
