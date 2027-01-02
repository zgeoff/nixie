import type { MovedNotice } from '../types.ts';

// A notice of a move of many facts at once.
export function buildMockMovedNotice(overrides: Partial<MovedNotice> = {}): MovedNotice {
  return {
    noticeID: 'notice-2',
    actionID: 'notice-2',
    seq: 2,
    atMs: 1_800_000_000_000,
    actorID: 'actor-assistant',
    threadID: 'conversation',
    change: 'moved',
    items: 15,
    topics: { from: 'Places', to: 'Town' },
    ...overrides,
  };
}
