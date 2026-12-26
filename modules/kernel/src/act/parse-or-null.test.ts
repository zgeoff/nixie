import { expect, test } from 'bun:test';
import { UnreadableEventError } from '@heynixie/events';
import { parseOrNull } from './parse-or-null.ts';

test('it gives what the parser gives', () => {
  expect(parseOrNull(() => ({ bed: 'north' }))).toStrictEqual({ bed: 'north' });
});

test('it gives null for a body that does not fit its kind', () => {
  const parsed = parseOrNull(() => {
    throw new UnreadableEventError('garden.planted', 'bed');
  });

  expect(parsed).toBeNull();
});

test('it throws any other error on', () => {
  expect(() =>
    parseOrNull(() => {
      throw new Error('the shed is locked');
    }),
  ).toThrow('the shed is locked');
});
