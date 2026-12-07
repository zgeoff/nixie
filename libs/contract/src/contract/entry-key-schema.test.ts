import { expect, test } from 'bun:test';
import { entryKeySchema } from './entry-key-schema';

test('it accepts 32 bytes as base64url with no padding', () => {
  const key = new Uint8Array(32).fill(9).toBase64({ alphabet: 'base64url', omitPadding: true });

  expect(entryKeySchema.safeParse(key).success).toBeTrue();
});

test.each([
  { title: 'of 31 bytes', key: 'A'.repeat(42) },
  { title: 'of 33 bytes', key: 'A'.repeat(44) },
  { title: 'with padding', key: `${'A'.repeat(43)}=` },
  { title: 'with a character that is not base64url', key: `${'A'.repeat(42)}+` },
])('it refuses a key $title', (row) => {
  expect(entryKeySchema.safeParse(row.key).success).toBeFalse();
});
