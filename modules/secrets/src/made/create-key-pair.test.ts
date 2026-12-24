import { expect, test } from 'bun:test';
import { createKeyPair } from './create-key-pair.ts';

test('it gives the public half as the raw point that a browser subscribes with', () => {
  const point = Buffer.from(createKeyPair().publicKey, 'base64url');

  expect([point.length, point[0]]).toStrictEqual([65, 4]);
});

test('it makes a different pair each time', () => {
  expect(createKeyPair()).not.toStrictEqual(createKeyPair());
});
