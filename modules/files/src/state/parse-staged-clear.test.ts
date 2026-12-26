import { expect, test } from 'bun:test';
import { UnreadableEventError } from '@heynixie/kernel';
import { parseStagedClear } from './parse-staged-clear.ts';

test('it reads when the file was staged, and drops a field it does not know', () => {
  expect(parseStagedClear({ atMs: 7, stale: true })).toStrictEqual({ atMs: 7 });
});

test.each([
  [{}, 'atMs'],
  [{ atMs: 'noon' }, 'atMs'],
])('it refuses %o, and names the kind and the field', (stored, field) => {
  expect(() => parseStagedClear(stored)).toThrowWithMessage(
    UnreadableEventError,
    `files.staged has no usable ${field}`,
  );
});
