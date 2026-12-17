import { expect, test } from 'bun:test';
import { packStoredVectors } from './pack-stored-vectors.ts';
import { parseStoredVectors } from './parse-stored-vectors.ts';

test('it reads back the vectors it packed, negative numbers included', () => {
  const first = Int8Array.from({ length: 256 }, (_, index) => (index % 2 === 0 ? -127 : 64));
  const second = Int8Array.from({ length: 256 }, (_, index) => index - 128);

  expect(parseStoredVectors(packStoredVectors([first, second]))).toStrictEqual([first, second]);
});

test('it packs no chunk as no bytes, and reads no bytes as no chunk', () => {
  expect(parseStoredVectors(packStoredVectors([]))).toStrictEqual([]);
});

test.each([1, 255, 257])(
  'it reads %p bytes, which no whole vector fills, as unreadable',
  (length) => {
    expect(parseStoredVectors(new Uint8Array(length))).toBeNull();
  },
);
