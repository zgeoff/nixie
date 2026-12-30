import type { MomentRead } from '../types.ts';

// A moment as moments.read answers it, on one page: two messages with a tool use between them.
export function buildMockMomentRead(overrides: Partial<MomentRead> = {}): MomentRead {
  return {
    momentID: 'moment-1',
    title: 'How the garden gets watered',
    isTitleYours: false,
    version: 1,
    state: 'active',
    threadID: 'conversation',
    keptAtMs: Date.UTC(2026, 9, 1, 9),
    editedAtMs: null,
    first: { subject: { type: 'threads.message', id: 'message-1' }, atMs: Date.UTC(2026, 9, 1, 8) },
    last: { subject: { type: 'threads.message', id: 'message-2' }, atMs: Date.UTC(2026, 9, 1, 8) },
    recordCount: 3,
    note: null,
    reflections: [],
    items: [],
    entries: [
      {
        messageID: 'message-1',
        who: 'user',
        atMs: Date.UTC(2026, 9, 1, 8),
        text: 'Which bed gets water first?',
        isCut: false,
      },
      {
        actionID: 'action-1',
        name: 'garden.read-beds',
        outcome: 'done',
        atMs: Date.UTC(2026, 9, 1, 8),
        input: '{"bed":"ferns"}',
        result: '{"moisture":"dry"}',
        isCut: false,
      },
      {
        messageID: 'message-2',
        who: 'assistant',
        atMs: Date.UTC(2026, 9, 1, 8),
        text: 'The ferns, because they are dry.',
        isCut: false,
      },
    ],
    next: null,
    agentID: 'agent-1',
    isSystem: false,
    ...overrides,
  };
}
