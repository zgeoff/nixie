import type { TaskTurn } from '../types.ts';

// A turn that ended and used no tool.
export function buildMockTurn(overrides: Partial<TaskTurn> = {}): TaskTurn {
  return {
    turnID: 'turn-1',
    startedAtMs: 1_800_000_000_000,
    endedAtMs: 1_800_000_060_000,
    outcome: 'finished',
    replyID: null,
    isSilent: false,
    tools: [],
    context: null,
    failedSummaries: 0,
    compaction: null,
    shownItems: [],
    ...overrides,
  };
}
