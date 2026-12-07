import { expect, test } from 'bun:test';
import { pickKeyFit } from './pick-key-fit';

test.each([
  { isSealed: true, hasPRF: false, hasEntryKey: true, fit: 'entry_key' },
  { isSealed: true, hasPRF: true, hasEntryKey: false, fit: 'key_mismatch' },
  { isSealed: true, hasPRF: true, hasEntryKey: true, fit: 'key_mismatch' },
  { isSealed: true, hasPRF: false, hasEntryKey: false, fit: 'key_mismatch' },
  { isSealed: false, hasPRF: true, hasEntryKey: false, fit: 'prf' },
  { isSealed: false, hasPRF: false, hasEntryKey: true, fit: 'key_mismatch' },
  { isSealed: false, hasPRF: true, hasEntryKey: true, fit: 'key_mismatch' },
  { isSealed: false, hasPRF: false, hasEntryKey: false, fit: 'no_prf' },
] as const)(
  'it picks $fit for sealed $isSealed, a PRF output $hasPRF and an entry key $hasEntryKey',
  (row) => {
    expect(
      pickKeyFit({ isSealed: row.isSealed, hasPRF: row.hasPRF, hasEntryKey: row.hasEntryKey }),
    ).toBe(row.fit);
  },
);
