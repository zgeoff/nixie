import { expect, test } from 'bun:test';
import { readRecalled } from './read-recalled.ts';

test('it returns the answer of a recall that gave items', () => {
  const value = { kind: 'recalled' as const, items: ['Likes rain'] };

  expect(readRecalled({ kind: 'done', value })).toStrictEqual(value);
});

test.each([
  ['did not run', { kind: 'denied' }],
  ['opened a topic', { kind: 'done' as const, value: { kind: 'topic' as const } }],
])('it throws for a recall that %s', (_, result) => {
  expect(() => readRecalled(result)).toThrow();
});
