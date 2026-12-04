import { expect, test } from 'bun:test';
import { prfUnlockSchema } from './prf-unlock-schema';

test('it accepts the 32 bytes of a passkey PRF output as base64url, padded or not', () => {
  const output = new Uint8Array(32).fill(9).toBase64({ alphabet: 'base64url' });

  const parsed = [
    prfUnlockSchema.safeParse({ credentialID: 'credential-plum', output }).success,
    prfUnlockSchema.safeParse({
      credentialID: 'credential-plum',
      output: output.replace(/=+$/u, ''),
    }).success,
  ];

  expect(parsed).toStrictEqual([true, true]);
});

test.each([
  { title: 'one byte', bytes: 1 },
  { title: '16 bytes', bytes: 16 },
  { title: '33 bytes', bytes: 33 },
])('it refuses a PRF output of $title', (row) => {
  const output = new Uint8Array(row.bytes).toBase64({ alphabet: 'base64url' });

  expect(
    prfUnlockSchema.safeParse({ credentialID: 'credential-plum', output }).success,
  ).toBeFalse();
});

test('it refuses a PRF output with a character that is not base64url', () => {
  const output = `${'A'.repeat(42)}+`;

  expect(
    prfUnlockSchema.safeParse({ credentialID: 'credential-plum', output }).success,
  ).toBeFalse();
});
