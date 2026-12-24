import { expect, test } from 'bun:test';
import { deriveWrapKey } from './derive-wrap-key.ts';
import { openLockCopy } from './open-lock-copy.ts';
import { wrapLockCopy } from './wrap-lock-copy.ts';

async function setupTest() {
  const salt = 'c2FsdC1vZi10aGUtdmF1bHQ';

  const key = await deriveWrapKey(new Uint8Array(32).fill(7), salt, 'copy');

  return {
    salt,
    key,
    wrapped: await wrapLockCopy(new Uint8Array(64).fill(5), key, 'cred-desk'),
  };
}

test('it returns null for a copy bound to another credential', async () => {
  const ctx = await setupTest();
  const opened = await openLockCopy(ctx.wrapped, ctx.key, 'cred-phone');

  expect(opened).toBeNull();
});

test('it returns null for a key from another PRF output', async () => {
  const ctx = await setupTest();
  const other = await deriveWrapKey(new Uint8Array(32).fill(8), ctx.salt, 'copy');
  const opened = await openLockCopy(ctx.wrapped, other, 'cred-desk');

  expect(opened).toBeNull();
});

test('it returns null for a key from the same bytes used as a recovery code', async () => {
  const ctx = await setupTest();
  const other = await deriveWrapKey(new Uint8Array(32).fill(7), ctx.salt, 'recovery');
  const opened = await openLockCopy(ctx.wrapped, other, 'cred-desk');

  expect(opened).toBeNull();
});

test('it returns null for text that is no wrapped copy', async () => {
  const ctx = await setupTest();
  const opened = await openLockCopy('not base64url!', ctx.key, 'cred-desk');

  expect(opened).toBeNull();
});
