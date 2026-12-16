import { expect, test } from 'bun:test';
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
