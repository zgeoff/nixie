import { expect, test } from 'bun:test';
import { UnreadableEventError } from '@heynixie/kernel';
import { parseSignedInClear } from './parse-signed-in-clear.ts';

test.each([
  ['an action', '00000000-0000-4000-8000-000000000001'],
  ['no action', null],
])('it reads a sign-in by %s, and drops a field it does not know', (_name, actionID) => {
  const stored = { ref: 'shed/token/1', actionID, stale: true };
  const clear: unknown = parseSignedInClear('secrets.signed-in', stored);

  expect(clear).toStrictEqual({ ref: 'shed/token/1', actionID });
});

test.each([
  [{ actionID: null }, 'ref'],
  [{ ref: 'shed/token/1' }, 'actionID'],
  [{ ref: 'shed/token/1', actionID: 7 }, 'actionID'],
])('it refuses %o, and names the kind and the field', (stored, field) => {
  expect(() => parseSignedInClear('secrets.signed-in', stored)).toThrowWithMessage(
    UnreadableEventError,
    `secrets.signed-in has no usable ${field}`,
  );
});
