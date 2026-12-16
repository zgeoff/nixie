import { expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { openLocalKeyRing } from './open-local-key-ring.ts';

test.each([0, 16, 31, 33])('it refuses a root key of %i bytes', (length) => {
  expect(() => openLocalKeyRing(new Uint8Array(length))).toThrow('the root key must be 32 bytes');
});

test('it unwraps a key only under the key ID it was wrapped for', () => {
  const keyRing = openLocalKeyRing(crypto.getRandomValues(new Uint8Array(32)));
  const wrapped = keyRing.wrap('key-a', new Uint8Array([1, 2, 3]));

  expect(() => keyRing.unwrap('key-b', wrapped)).toThrow();
});

test('it unwraps the key it wrapped', () => {
  const keyRing = openLocalKeyRing(crypto.getRandomValues(new Uint8Array(32)));
  const wrapped = keyRing.wrap('key-a', new Uint8Array([1, 2, 3]));

  expect(keyRing.unwrap('key-a', wrapped)).toStrictEqual(new Uint8Array([1, 2, 3]));
});

test('it does not keep a reference to the root key the caller passed', () => {
  const rootKey = crypto.getRandomValues(new Uint8Array(32));
  const keyRing = openLocalKeyRing(rootKey);
  const sealed = keyRing.check.seal();

  rootKey.fill(0);

  expect(keyRing.check.matches(sealed)).toBe(true);
});

test('it gives the same fingerprint for the same purpose and value', () => {
  const keyRing = openLocalKeyRing(crypto.getRandomValues(new Uint8Array(32)));

  const value = new TextEncoder().encode('synthetic key');

  expect(keyRing.fingerprint('conversation', value)).toStrictEqual(
    keyRing.fingerprint('conversation', value),
  );
});

test('it gives different fingerprints for different purposes', () => {
  const keyRing = openLocalKeyRing(crypto.getRandomValues(new Uint8Array(32)));

  const value = new TextEncoder().encode('synthetic key');

  expect(keyRing.fingerprint('conversation', value)).not.toStrictEqual(
    keyRing.fingerprint('reminders', value),
  );
});

test('it gives different fingerprints under different root keys', () => {
  const value = new TextEncoder().encode('synthetic key');

  const first = openLocalKeyRing(crypto.getRandomValues(new Uint8Array(32)));
  const second = openLocalKeyRing(crypto.getRandomValues(new Uint8Array(32)));

  expect(first.fingerprint('conversation', value)).not.toStrictEqual(
    second.fingerprint('conversation', value),
  );
});

test('it gives a 32-byte fingerprint that is not the plain SHA-256 of the value', () => {
  const keyRing = openLocalKeyRing(crypto.getRandomValues(new Uint8Array(32)));

  const value = new TextEncoder().encode('synthetic key');

  const fingerprint = keyRing.fingerprint('conversation', value);

  expect({
    length: fingerprint.byteLength,
    isPlainHash: Buffer.from(fingerprint).equals(createHash('sha256').update(value).digest()),
  }).toStrictEqual({ length: 32, isPlainHash: false });
});

test('it refuses an empty purpose', () => {
  const keyRing = openLocalKeyRing(crypto.getRandomValues(new Uint8Array(32)));

  expect(() => keyRing.fingerprint('', new Uint8Array([1]))).toThrow(
    'a fingerprint needs a purpose',
  );
});
