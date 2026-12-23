import { expect, test } from 'bun:test';
import { collectTopics } from './collect-topics.ts';
import type { RememberedMemory } from './types.ts';

function setupTest() {
  const memories: readonly RememberedMemory[] = [
    'Garden/Beds',
    'Garden/Tools',
    'Garden',
    'Kitchen',
    'Attic',
  ].map((topic, index) => ({
    id: String(index),
    isKept: false,
    isPutAway: false,
    learnedAt: '2026-05-01',
    source: 'told',
    text: 'Anything',
    topic,
    usedAt: '2026-05-01',
  }));

  return { memories };
}

test('it counts by the first part of the path, the fullest first', () => {
  const ctx = setupTest();

  expect(collectTopics(ctx.memories)).toStrictEqual([
    { count: 3, id: 'Garden', name: 'Garden' },
    { count: 1, id: 'Attic', name: 'Attic' },
    { count: 1, id: 'Kitchen', name: 'Kitchen' },
  ]);
});
