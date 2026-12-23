import { expect, test } from 'bun:test';
import { UnreadableEventError } from '@heynixie/kernel';
import { parseRenewalClear } from './parse-renewal-clear.ts';

test('it reads a mark, and drops a field it does not know', () => {
  const renewal = parseRenewalClear('locker.secret-renewal', {
    renewal: { ref: 'shed/token/1', version: 2, isUnsure: true, isEnded: false, stale: true },
    stale: true,
  });

  expect(renewal).toStrictEqual({
    ref: 'shed/token/1',
    version: 2,
    isUnsure: true,
    isEnded: false,
  });
});

test.each([
  [{ renewal: { ref: '', version: 1, isUnsure: true, isEnded: false } }, 'renewal.ref'],
  [
    { renewal: { ref: 'shed/token/1', version: 0, isUnsure: true, isEnded: false } },
    'renewal.version',
  ],
  [{ renewal: { ref: 'shed/token/1', version: 1, isEnded: false } }, 'renewal.isUnsure'],
  [{ renewal: { ref: 'shed/token/1', version: 1, isUnsure: true } }, 'renewal.isEnded'],
  [{}, 'renewal'],
])('it refuses %o, and names the kind and the field', (stored, field) => {
  expect(() => parseRenewalClear('locker.secret-renewal', stored)).toThrowWithMessage(
    UnreadableEventError,
    `locker.secret-renewal has no usable ${field}`,
  );
});
