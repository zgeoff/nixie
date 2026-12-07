import { expect, test } from 'bun:test';
import { lockPublicKeySchema } from './lock-public-key-schema';

test('it accepts a public key of 422 bytes as base64url with no padding', () => {
  const publicKey = new Uint8Array(422)
    .fill(3)
    .toBase64({ alphabet: 'base64url', omitPadding: true });

  expect(lockPublicKeySchema.safeParse(publicKey).success).toBeTrue();
});

test.each([
  { title: 'shorter than 64 characters', publicKey: 'A'.repeat(63) },
  { title: 'longer than 1024 characters', publicKey: 'A'.repeat(1025) },
  { title: 'with a character that is not base64url', publicKey: `${'A'.repeat(80)}/` },
])('it refuses a public key $title', (row) => {
  expect(lockPublicKeySchema.safeParse(row.publicKey).success).toBeFalse();
});
