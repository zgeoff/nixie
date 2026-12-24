import { expect, test } from 'bun:test';
import { parseSecretPayload } from './parse-secret-payload.ts';

test.each([
  [
    { value: 'trowel-token-1', label: 'seed shop', shortID: 'acc_7k2d' },
    {
      value: 'trowel-token-1',
      label: 'seed shop',
      shortID: 'acc_7k2d',
      locked: null,
      signingKey: null,
    },
  ],
  [
    { value: 'trowel-token-1', label: null },
    { value: 'trowel-token-1', label: null, shortID: null, locked: null, signingKey: null },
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
    locked: null,
    signingKey: null,
  });
});

test.each([
  [
    { value: 'trowel-token-1', label: 7, shortID: 7 },
    { value: 'trowel-token-1', label: null, shortID: null, locked: null, signingKey: null },
  ],
  [
    { value: 7, label: 'seed shop', shortID: 'acc_7k2d' },
    { value: null, label: 'seed shop', shortID: 'acc_7k2d', locked: null, signingKey: null },
  ],
  [{}, { value: null, label: null, shortID: null, locked: null, signingKey: null }],
])('it reads each text of %o that fits', (payload, sealed) => {
  expect(parseSecretPayload('locker.secret-stored', payload)).toStrictEqual(sealed);
});
