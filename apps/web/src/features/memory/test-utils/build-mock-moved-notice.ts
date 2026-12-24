import type { MovedNotice } from '../types.ts';

// A notice of a move of many facts at once, still open to undo.
export function buildMockMovedNotice(overrides: Partial<MovedNotice> = {}): MovedNotice {
  return {
    noticeID: 'notice-2',
    seq: 2,
    atMs: 1_800_000_000_000,
    actorID: 'actor-assistant',
    change: 'moved',
    items: 15,
    topics: { from: 'Places', to: 'Town' },
    undo: 'available',
    ...overrides,
  };
}
