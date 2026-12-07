import { expect, test } from 'bun:test';
import { lockCopySchema } from './lock-copy-schema';

test('it accepts a wrapped lock private key as base64url with no padding', () => {
  const copy = new Uint8Array(1822).fill(7).toBase64({ alphabet: 'base64url', omitPadding: true });

  expect(lockCopySchema.safeParse(copy).success).toBeTrue();
});

test.each([
  { title: 'shorter than an IV and a tag', copy: 'A'.repeat(63) },
  { title: 'longer than 4096 characters', copy: 'A'.repeat(4097) },
  { title: 'with a character that is not base64url', copy: `${'A'.repeat(80)}+` },
  { title: 'with padding', copy: `${'A'.repeat(80)}=` },
])('it refuses a copy $title', (row) => {
  expect(lockCopySchema.safeParse(row.copy).success).toBeFalse();
});
