import { expect, test } from 'bun:test';
import { buildMemories } from './build-memories.ts';
import { collectGroup } from './collect-group.ts';
import { collectTopics } from './collect-topics.ts';

function setupTest() {
  return buildMemories({
    counts: { Garden: 60, Home: 40 },
    endingCount: 3,
    guessCount: 25,
    putAwayCount: 7,
    restingCount: 12,
    written: [
      {
        learnedAt: '2026-11-09',
        source: 'guess',
        text: 'The kettle whistles in C.',
        topic: 'Home',
      },
    ],
  });
}

test('it fills each topic to its count, the written ones included', () => {
  const known = setupTest().filter((memory) => !memory.isPutAway);

  expect(collectTopics(known)).toStrictEqual([
    { count: 60, id: 'Garden', name: 'Garden' },
    { count: 40, id: 'Home', name: 'Home' },
  ]);
});

test.each([
  ['ending', 3],
  ['guesses', 25],
  ['kept', 0],
  ['new', 1],
  ['putAway', 7],
  ['resting', 12],
] as const)('it puts the planned number in the group %p', (group, expected) => {
  expect(collectGroup(setupTest(), group, '2026-11-10')).toHaveLength(expected);
});

test('it gives each memory its own ID and words', () => {
  const memories = setupTest();

  expect([
    new Set(memories.map((memory) => memory.id)).size,
    new Set(memories.map((memory) => memory.text)).size,
  ]).toStrictEqual([memories.length, memories.length]);
});
