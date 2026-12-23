import { expect, test } from 'bun:test';
import { collectTopics, collectTopicsInside, isInTopic } from './collect-topics.ts';
import type { RememberedMemory } from './types.ts';

function setupTest() {
  const memories: readonly RememberedMemory[] = [
    'Garden/Beds',
    'Garden/Tools',
    'Garden/Beds',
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

test('#collectTopics counts by the first part of the path, the fullest first', () => {
  const ctx = setupTest();

  expect(collectTopics(ctx.memories)).toStrictEqual([
    { count: 4, id: 'Garden', name: 'Garden' },
    { count: 1, id: 'Attic', name: 'Attic' },
    { count: 1, id: 'Kitchen', name: 'Kitchen' },
  ]);
});

test('#collectTopicsInside lists the topic, then the ones inside it', () => {
  const ctx = setupTest();

  expect(collectTopicsInside(ctx.memories, 'Garden/Tools')).toStrictEqual([
    { count: 4, id: 'Garden', name: 'Garden' },
    { count: 2, id: 'Garden/Beds', isInside: true, name: 'Beds' },
    { count: 1, id: 'Garden/Tools', isInside: true, name: 'Tools' },
  ]);
});

test.each([
  ['Garden', 'Garden', true],
  ['Garden/Beds', 'Garden', true],
  ['Gardening', 'Garden', false],
])('#isInTopic of %p in %p is %p', (path, topic, expected) => {
  expect(isInTopic(path, topic)).toBe(expected);
});
