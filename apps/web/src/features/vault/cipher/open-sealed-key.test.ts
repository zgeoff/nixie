import { expect, test } from 'bun:test';
import { createLockKeyPair } from './create-lock-key-pair.ts';
import { openSealedKey } from './open-sealed-key.ts';
import { sealLockKey } from './test-utils/seal-lock-key.ts';

async function setupTest() {
  const pair = await createLockKeyPair();

  return {
    pair,
    sealed: await sealLockKey(new Uint8Array(32).fill(251), pair.publicKey),
  };
}

test('it opens a key sealed to the public half, as base64url', async () => {
  const ctx = await setupTest();
  const opened = await openSealedKey(ctx.sealed, ctx.pair.privateKey);

  expect(opened).toBe('-_v7-_v7-_v7-_v7-_v7-_v7-_v7-_v7-_v7-_v7-_s');
});

test('it returns null for the private half of another key pair', async () => {
  const ctx = await setupTest();
  const other = await createLockKeyPair();
  const opened = await openSealedKey(ctx.sealed, other.privateKey);

  expect(opened).toBeNull();
});

test('it returns null for text that is no sealed key', async () => {
  const ctx = await setupTest();
  const opened = await openSealedKey('not base64url!', ctx.pair.privateKey);

  expect(opened).toBeNull();
});
