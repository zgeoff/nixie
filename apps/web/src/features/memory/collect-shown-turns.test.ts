import { expect, test } from 'bun:test';
import { collectShownTurns } from './collect-shown-turns.ts';

test('it lists the memories that each turn was shown, and leaves out a turn that was shown none', () => {
  const turn = {
    turnID: 'turn-1',
    startedAtMs: 1_800_000_000_000,
    endedAtMs: null,
    outcome: null,
    replyID: null,
    isSilent: false,
    tools: [],
    context: null,
    failedSummaries: 0,
    compaction: null,
    shownItems: [],
  };

  expect(
    collectShownTurns([
      {
        ...turn,
        shownItems: ['memory:item-1@2', 'memory:item-1@2', 'memory-news:all@90', 'skills:tidy@1'],
      },
      { ...turn, turnID: 'turn-2', shownItems: ['memory-pinned:item-1@2'] },
    ]),
  ).toStrictEqual([
    {
      turnID: 'turn-1',
      atMs: 1_800_000_000_000,
      endedAtMs: null,
      versions: [{ itemID: 'item-1', version: 2 }],
    },
  ]);
});
