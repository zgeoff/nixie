import { expect, test } from 'bun:test';
import { createLockKeyPair } from './create-lock-key-pair.ts';
import { probeLockKeyPair } from './probe-lock-key-pair.ts';

test('it is false for the private half of another key pair', async () => {
  const pair = await createLockKeyPair();
  const other = await createLockKeyPair();
  const isPair = await probeLockKeyPair(other.privateKey, pair.publicKey);

  expect(isPair).toBeFalse();
});

test('it is false for bytes that are no private key', async () => {
  const pair = await createLockKeyPair();
  const isPair = await probeLockKeyPair(new Uint8Array(64).fill(5), pair.publicKey);

  expect(isPair).toBeFalse();
});

test('it is false for text that is no public key', async () => {
  const pair = await createLockKeyPair();
  const isPair = await probeLockKeyPair(pair.privateKey, 'not base64url!');

  expect(isPair).toBeFalse();
});
