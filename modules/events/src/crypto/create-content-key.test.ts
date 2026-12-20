import { expect, test } from 'bun:test';
import { createContentKey } from './create-content-key.ts';
import { sealBytes, unsealBytes } from './seal-bytes.ts';

test('it creates a key that seals and opens bytes', () => {
  const key = createContentKey();
  const sealed = sealBytes(key, new Uint8Array([1, 2, 3]), ['file', 'f-1']);

  expect(unsealBytes(key, sealed, ['file', 'f-1'])).toStrictEqual(new Uint8Array([1, 2, 3]));
});

test('it creates a different key each time', () => {
  const first = createContentKey();
  const second = createContentKey();

  expect(Buffer.from(first).equals(Buffer.from(second))).toBe(false);
});
