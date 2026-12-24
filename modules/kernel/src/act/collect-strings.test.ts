import { expect, test } from 'bun:test';
import { collectStrings } from './collect-strings.ts';

test('it gives each string of a nested value in order, and nothing else', () => {
  const strings = collectStrings({ title: 'Fence', posts: [{ name: 'north' }, 4, null], ok: true });

  expect(strings).toStrictEqual(['Fence', 'north']);
});
