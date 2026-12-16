import { expect, test } from 'bun:test';
import { scheduling } from './scheduling.ts';

test('it accepts a handler topic of hyphenated words', () => {
  const feature = scheduling({ handlers: { 'garden-tools': () => ({ kind: 'done' }) } });

  expect(feature.name).toBe('scheduling');
});

test.each([
  { case: 'capitals', topic: 'Garden' },
  { case: 'a slash', topic: 'garden/tools' },
  { case: 'a trailing hyphen', topic: 'garden-' },
])('it throws for a handler topic with $case', (row) => {
  const handlers = { [row.topic]: () => ({ kind: 'done' }) as const };

  expect(() => scheduling({ handlers })).toThrowWithMessage(RangeError, /topic/u);
});
