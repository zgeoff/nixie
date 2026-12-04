import { expect, test } from 'bun:test';
import { buildSealedBytes } from './build-sealed-bytes';
import { parseSealedBytes } from './parse-sealed-bytes';

test.each(['plain-password-12', '\uFEFFkeeps-its-byte-order-mark', 'ünïcode 🔑 pässword', 'x'])(
  'it returns the value %s that was packed for the same key and column',
  (value) => {
    const bytes = buildSealedBytes('key-1', 'secret', value);

    expect(parseSealedBytes(bytes, 'key-1', 'secret')).toBe(value);
  },
);

test('it packs to a size that the key store can wrap', () => {
  const bytes = buildSealedBytes('key-1', 'secret', 'abc');

  expect(bytes.length % 8).toBe(0);
});

test.each([
  { keyID: 'key-2', column: 'secret' },
  { keyID: 'key-1', column: 'label' },
])('it returns null for a value packed for another key or column: $keyID $column', (opened) => {
  const bytes = buildSealedBytes('key-1', 'secret', 'plain-password-12');

  expect(parseSealedBytes(bytes, opened.keyID, opened.column)).toBeNull();
});

test('it returns null for bytes that are cut short', () => {
  const bytes = buildSealedBytes('key-1', 'secret', 'plain-password-12');

  expect(parseSealedBytes(bytes.subarray(0, 12), 'key-1', 'secret')).toBeNull();
});
