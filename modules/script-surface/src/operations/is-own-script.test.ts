import { expect, test } from 'bun:test';
import { isOwnScript } from './is-own-script.ts';

test.each([
  ['the user', [], true],
  ['the thread that started it', [{ type: 'threads.thread', id: 'pruning' }], true],
  ['another thread', [{ type: 'threads.thread', id: 'sowing' }], false],
])('it judges a script for %s', (_who, cause, isOwn) => {
  expect(isOwnScript({ starter_id: 'pruning' }, cause)).toBe(isOwn);
});
