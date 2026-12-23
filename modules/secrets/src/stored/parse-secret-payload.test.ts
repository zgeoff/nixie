import { expect, test } from 'bun:test';
import { UnreadableEventError } from '@heynixie/kernel';
import { parseSecretPayload } from './parse-secret-payload.ts';

test.each([
  [
    { value: 'trowel-token-1', label: 'seed shop', shortID: 'acc_7k2d' },
    { value: 'trowel-token-1', label: 'seed shop', shortID: 'acc_7k2d' },
  ],
  [
    { value: 'trowel-token-1', label: null },
    { value: 'trowel-token-1', label: null, shortID: null },
  ],
])('it reads %o', (payload, sealed) => {
  expect(parseSecretPayload('locker.secret-stored', payload)).toStrictEqual(sealed);
});

test('it drops a field it does not know', () => {
  const payload = { value: 'trowel-token-1', label: 'seed shop', stale: true };

  expect(parseSecretPayload('locker.secret-stored', payload)).toStrictEqual({
    value: 'trowel-token-1',
    label: 'seed shop',
    shortID: null,
  });
});

test('it reads the value beside a label and a short ID that do not fit', () => {
  const payload = { value: 'trowel-token-1', label: 7, shortID: 7 };

  expect(parseSecretPayload('locker.secret-stored', payload)).toStrictEqual({
    value: 'trowel-token-1',
    label: null,
    shortID: null,
  });
});

test.each([
  [{ label: 'seed shop' }, 'value'],
  [{ value: 7, label: 'seed shop' }, 'value'],
])('it refuses %o, and names the kind and the field', (stored, field) => {
  expect(() => parseSecretPayload('locker.secret-stored', stored)).toThrowWithMessage(
    UnreadableEventError,
    `locker.secret-stored has no usable ${field}`,
  );
});
