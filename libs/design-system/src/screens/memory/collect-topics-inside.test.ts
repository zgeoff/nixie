import { expect, test } from 'bun:test';
import { collectTopicsInside } from './collect-topics-inside.ts';
import type { RememberedMemory } from './types.ts';

function setupTest() {
  const memories: readonly RememberedMemory[] = [
    'Garden/Beds',
    'Garden/Tools',
    'Garden/Beds/Raised',
    'Garden',
    'Kitchen',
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

test('it lists the topic, then the ones inside it, each with all it holds', () => {
  const ctx = setupTest();

  expect(collectTopicsInside(ctx.memories, 'Garden/Tools')).toStrictEqual([
    { count: 4, id: 'Garden', name: 'Garden' },
    { count: 2, id: 'Garden/Beds', isInside: true, name: 'Beds' },
    { count: 1, id: 'Garden/Beds/Raised', isInside: true, name: 'Beds/Raised' },
    { count: 1, id: 'Garden/Tools', isInside: true, name: 'Tools' },
  ]);
});
