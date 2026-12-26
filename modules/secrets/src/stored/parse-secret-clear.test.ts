import { expect, test } from 'bun:test';
import { UnreadableEventError } from '@heynixie/kernel';
import { parseSecretClear } from './parse-secret-clear.ts';

test.each([
  { ref: 'shed/token/1', version: 1, change: 'created' as const },
  { ref: 'shed/token/1', version: 3, change: 'withdrawn' as const, isUnsure: true },
])('it reads %o', (secret) => {
  expect(parseSecretClear('locker.secret-stored', { secret })).toStrictEqual(secret);
});

test('it drops a field it does not know', () => {
  const secret = { ref: 'shed/token/1', version: 2, change: 'replaced', stale: true };

  expect(parseSecretClear('locker.secret-stored', { secret, stale: true })).toStrictEqual({
    ref: 'shed/token/1',
    version: 2,
    change: 'replaced',
  });
});

test.each([
  [{ secret: { ref: '', version: 1, change: 'created' } }, 'secret.ref'],
  [{ secret: { ref: 'shed/token/1', version: 0, change: 'created' } }, 'secret.version'],
  [{ secret: { ref: 'shed/token/1', version: 1, change: 'lent' } }, 'secret.change'],
  [
    { secret: { ref: 'shed/token/1', version: 1, change: 'withdrawn', isUnsure: 1 } },
    'secret.isUnsure',
  ],
  [{}, 'secret'],
  [null, 'content'],
])('it refuses %o, and names the kind and the field', (stored, field) => {
  expect(() => parseSecretClear('locker.secret-stored', stored)).toThrowWithMessage(
    UnreadableEventError,
    `locker.secret-stored has no usable ${field}`,
  );
});
