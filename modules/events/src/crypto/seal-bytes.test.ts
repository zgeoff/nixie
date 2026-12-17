import { expect, test } from 'bun:test';
import { sealBytes, unsealBytes } from './seal-bytes.ts';

test('it opens what it sealed under the same key and context', () => {
  const key = crypto.getRandomValues(new Uint8Array(32));
  const sealed = sealBytes(key, new Uint8Array([1, 2, 3]), ['payload', 'e-1', 'notes.written']);

  expect(unsealBytes(key, sealed, ['payload', 'e-1', 'notes.written'])).toStrictEqual(
    new Uint8Array([1, 2, 3]),
  );
});

test('it seals the same bytes differently each time', () => {
  const key = crypto.getRandomValues(new Uint8Array(32));
  const first = sealBytes(key, new Uint8Array([1]), ['payload', 'e-1', 'notes.written']);
  const second = sealBytes(key, new Uint8Array([1]), ['payload', 'e-1', 'notes.written']);

  expect(Buffer.from(first).equals(Buffer.from(second))).toBe(false);
});

test.each([
  ['another event', ['payload', 'e-2', 'notes.written']],
  ['another kind', ['payload', 'e-1', 'notes.other']],
  ['an attachment slot', ['attachment', 'e-1', 'notes.written', 'a-1']],
])('it refuses to open a ciphertext moved to %s', (_name, context) => {
  const key = crypto.getRandomValues(new Uint8Array(32));
  const sealed = sealBytes(key, new Uint8Array([1, 2, 3]), ['payload', 'e-1', 'notes.written']);

  expect(() => unsealBytes(key, sealed, context)).toThrow();
});

test('it refuses to open a ciphertext with one byte changed', () => {
  const key = crypto.getRandomValues(new Uint8Array(32));
  const sealed = sealBytes(key, new Uint8Array([1, 2, 3]), ['payload', 'e-1', 'notes.written']);

  const altered = Uint8Array.from(sealed, (byte, index) =>
    index === sealed.length - 1 ? byte ^ 1 : byte,
  );

  expect(() => unsealBytes(key, altered, ['payload', 'e-1', 'notes.written'])).toThrow();
});

test('it refuses to open a ciphertext under another key', () => {
  const sealed = sealBytes(crypto.getRandomValues(new Uint8Array(32)), new Uint8Array([1]), [
    'payload',
    'e-1',
    'notes.written',
  ]);

  const otherKey = crypto.getRandomValues(new Uint8Array(32));

  expect(() => unsealBytes(otherKey, sealed, ['payload', 'e-1', 'notes.written'])).toThrow();
});
