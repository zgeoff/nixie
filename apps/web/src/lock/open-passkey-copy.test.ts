import { expect, test } from 'bun:test';
import { deriveWrapKey } from './derive-wrap-key';
import { openPasskeyCopy } from './open-passkey-copy';
import { wrapLockCopy } from './wrap-lock-copy';

async function setupTest() {
  const salt = 'c2FsdC1vZi10aGUtdmF1bHQ';

  const privateKey = new Uint8Array(64).fill(5);
  const output = new Uint8Array(32).fill(7);

  const key = await deriveWrapKey(output, salt, 'copy');

  return {
    salt,
    privateKey,
    prfOutput: output.toBase64({ alphabet: 'base64url' }),
    lock: {
      publicKey: 'cHVibGljLWtleQ',
      copies: [
        { credentialID: 'cred-desk', wrapped: await wrapLockCopy(privateKey, key, 'cred-desk') },
      ],
    },
  };
}

test('it returns the bytes that the copy of the tapped passkey wraps', async () => {
  const ctx = await setupTest();

  const opened = await openPasskeyCopy(ctx.lock, {
    credentialID: 'cred-desk',
    prfOutput: ctx.prfOutput,
    salt: ctx.salt,
  });

  expect(opened).toStrictEqual(ctx.privateKey);
});

test('it throws no_copy for a passkey with no copy in the challenge, whatever its PRF output', async () => {
  const ctx = await setupTest();

  const opening = openPasskeyCopy(ctx.lock, {
    credentialID: 'cred-phone',
    prfOutput: undefined,
    salt: ctx.salt,
  });

  await expect(opening).rejects.toMatchObject({ name: 'LockCopyError', reason: 'no_copy' });
});

test('it throws no_prf for a passkey with a copy that returned no PRF output', async () => {
  const ctx = await setupTest();

  const opening = openPasskeyCopy(ctx.lock, {
    credentialID: 'cred-desk',
    prfOutput: undefined,
    salt: ctx.salt,
  });

  await expect(opening).rejects.toMatchObject({ name: 'LockCopyError', reason: 'no_prf' });
});

test('it throws bad_copy for a PRF output that does not open the copy', async () => {
  const ctx = await setupTest();

  const opening = openPasskeyCopy(ctx.lock, {
    credentialID: 'cred-desk',
    prfOutput: new Uint8Array(32).fill(8).toBase64({ alphabet: 'base64url' }),
    salt: ctx.salt,
  });

  await expect(opening).rejects.toMatchObject({ name: 'LockCopyError', reason: 'bad_copy' });
});
