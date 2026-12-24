import { expect, test } from 'bun:test';
import { toDerivedKey } from './to-derived-key.ts';

test('it returns the 32 bytes that a passkey derived', () => {
  expect(toDerivedKey(new Uint8Array(32).fill(7).buffer)).toStrictEqual(new Uint8Array(32).fill(7));
});

test('it returns only the bytes of a view on a larger buffer, as a copy', () => {
  const buffer = new Uint8Array(64).fill(1);

  buffer.fill(7, 16, 48);

  const derived = toDerivedKey(new DataView(buffer.buffer, 16, 32));

  buffer.fill(0);

  expect(derived).toStrictEqual(new Uint8Array(32).fill(7));
});

test.each([
  ['nothing', undefined],
  ['no bytes', new ArrayBuffer(0)],
  ['31 bytes', new ArrayBuffer(31)],
  ['33 bytes', new ArrayBuffer(33)],
  ['a short view on a buffer of 32 bytes', new Uint8Array(new ArrayBuffer(32), 0, 16)],
])('it returns null when a passkey derived %s', (_, result) => {
  expect(toDerivedKey(result)).toBeNull();
});
