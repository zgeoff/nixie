import { expect, test } from 'bun:test';
import { buildMockTurn } from './build-mock-turn.ts';

test('it builds a finished turn with each override', () => {
  expect(buildMockTurn({ turnID: 'turn-7', replyID: null })).toStrictEqual({
    turnID: 'turn-7',
    startedAtMs: 1_800_000_000_000,
    endedAtMs: 1_800_000_002_000,
    outcome: 'finished',
    replyID: null,
    isSilent: false,
    tools: [],
    context: null,
    failedSummaries: 0,
    compaction: null,
    shownItems: [],
  });
});
