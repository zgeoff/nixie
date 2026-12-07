import { expect, test } from 'bun:test';
import { sealedEntryKeySchema } from './sealed-entry-key-schema';

test('it accepts 384 bytes as base64url with no padding', () => {
  const sealed = new Uint8Array(384).fill(3).toBase64({ alphabet: 'base64url', omitPadding: true });

  expect(sealedEntryKeySchema.safeParse(sealed).success).toBeTrue();
});

test.each([
  { title: 'of 383 bytes', sealed: 'A'.repeat(511) },
  { title: 'of 385 bytes', sealed: 'A'.repeat(514) },
  { title: 'with a character that is not base64url', sealed: `${'A'.repeat(511)}/` },
])('it refuses a sealed key $title', (row) => {
  expect(sealedEntryKeySchema.safeParse(row.sealed).success).toBeFalse();
});
