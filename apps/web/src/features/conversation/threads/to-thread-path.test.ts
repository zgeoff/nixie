import { expect, test } from 'bun:test';
import { toThreadPath } from './to-thread-path.ts';

test('it keeps a thread ID as one part of the address', () => {
  expect(toThreadPath('shed/door')).toBe('/threads/shed%2Fdoor');
});

test('it opens the main conversation at its own page', () => {
  expect(toThreadPath('conversation')).toBe('/');
});
