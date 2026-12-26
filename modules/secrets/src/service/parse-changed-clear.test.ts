import { expect, test } from 'bun:test';
import { UnreadableEventError } from '@heynixie/kernel';
import { parseChangedClear } from './parse-changed-clear.ts';

test('it reads the ref, and drops a field it does not know', () => {
  const clear = parseChangedClear('secrets.sites-changed', { ref: 'shed/token/1', stale: true });

  expect(clear).toStrictEqual({ ref: 'shed/token/1' });
});

test.each([
  [{}, 'ref'],
  [{ ref: 7 }, 'ref'],
])('it refuses %o, and names the kind and the field', (stored, field) => {
  expect(() => parseChangedClear('secrets.sites-changed', stored)).toThrowWithMessage(
    UnreadableEventError,
    `secrets.sites-changed has no usable ${field}`,
  );
});
