import { expect, test } from 'bun:test';
import { buildMockMemory } from './build-mock-memory.ts';

test('it gives each memory its own ID', () => {
  expect(buildMockMemory().id).not.toBe(buildMockMemory().id);
});

test('it takes the fields a test sets', () => {
  expect(buildMockMemory({ id: 'fern', isKept: true })).toStrictEqual({
    id: 'fern',
    isKept: true,
    isPutAway: false,
    learnedAt: '2026-06-01',
    source: 'told',
    text: 'The fern likes shade.',
    topic: 'Garden',
    usedAt: '2026-11-08',
  });
});
