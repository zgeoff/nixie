import { expect, test } from 'bun:test';
import { deriveWrapKey } from './derive-wrap-key.ts';
import { openLockCopy } from './open-lock-copy.ts';
import { wrapLockCopy } from './wrap-lock-copy.ts';

async function setupTest() {
  const salt = 'c2FsdC1vZi10aGUtdmF1bHQ';

  const privateKey = new Uint8Array(64).fill(5);

  const key = await deriveWrapKey(new Uint8Array(32).fill(7), salt, 'copy');

  return {
    salt,
    privateKey,
    key,
    wrapped: await wrapLockCopy(privateKey, key, 'cred-desk'),
  };
}

test('it wraps the bytes so the same key and credential open them again', async () => {
  const ctx = await setupTest();
  const opened = await openLockCopy(ctx.wrapped, ctx.key, 'cred-desk');

  expect(opened).toStrictEqual(ctx.privateKey);
});

test('it writes a 12-byte IV, the ciphertext and a 16-byte tag as base64url', async () => {
  const ctx = await setupTest();

  const bytes = Uint8Array.fromBase64(ctx.wrapped, { alphabet: 'base64url' });

  expect({
    length: bytes.length,
    isBase64URL: /^[A-Za-z0-9_-]+$/u.test(ctx.wrapped),
  }).toStrictEqual({
    length: 12 + 64 + 16,
    isBase64URL: true,
  });
});

test('it wraps the same bytes to different text each time', async () => {
  const ctx = await setupTest();
  const again = await wrapLockCopy(ctx.privateKey, ctx.key, 'cred-desk');

  expect(again).not.toBe(ctx.wrapped);
});
