import { expect, test } from 'bun:test';
import { sealBytes, unsealBytes } from './seal-bytes.ts';

test('it opens what it sealed under the same key and context', () => {
  const key = crypto.getRandomValues(new Uint8Array(32));
  const sealed = sealBytes(key, new Uint8Array([1, 2, 3]), ['payload', 'e-1', 'notes.written']);

  expect(unsealBytes(key, sealed, ['payload', 'e-1', 'notes.written'])).toStrictEqual(
    new Uint8Array([1, 2, 3]),
  );
});

test('it opens bytes longer than one piece whole', () => {
  const key = crypto.getRandomValues(new Uint8Array(32));
  const plain = Uint8Array.from({ length: 1024 * 1024 + 3 }, (_, index) => index % 251);
  const sealed = sealBytes(key, plain, ['attachment', 'e-1', 'a-1']);

  expect(unsealBytes(key, sealed, ['attachment', 'e-1', 'a-1'])).toStrictEqual(plain);
});

test('it refuses to open bytes with one byte changed in a later piece', () => {
  const key = crypto.getRandomValues(new Uint8Array(32));

  const plain = new Uint8Array(1024 * 1024 + 3);

  const sealed = sealBytes(key, plain, ['attachment', 'e-1', 'a-1']);

  const altered = Uint8Array.from(sealed, (byte, index) =>
    index === sealed.length - 2 ? byte ^ 1 : byte,
  );

  expect(() => unsealBytes(key, altered, ['attachment', 'e-1', 'a-1'])).toThrow();
});

test('it opens bytes sealed whole, as stored events and attachments hold them', () => {
  const key = Uint8Array.from({ length: 32 }, (_, index) => index);

  const sealed = Buffer.from(
    '6b65c9b7ad828c47fc27a2b75aa4399333c952406e7a950090bfa8a130ce32d451e82c5d078c86234344ec1fb86de0a7',
    'hex',
  );

  expect(unsealBytes(key, sealed, ['attachment', 'e-1', 'a-1'])).toStrictEqual(
    new TextEncoder().encode('sealed before pieces'),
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
