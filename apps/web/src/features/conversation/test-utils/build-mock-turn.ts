import type { Turn } from '../turns/types.ts';

// A turn as agent.turns answers it: one that finished in 2 seconds with the reply msg-2 and no tools.
export function buildMockTurn(overrides: Partial<Turn> = {}): Turn {
  return {
    turnID: 'turn-1',
    startedAtMs: 1_800_000_000_000,
    endedAtMs: 1_800_000_002_000,
    outcome: 'finished',
    replyID: 'msg-2',
    isSilent: false,
    tools: [],
    context: null,
    failedSummaries: 0,
    compaction: null,
    shownItems: [],
    ...overrides,
  };
}
