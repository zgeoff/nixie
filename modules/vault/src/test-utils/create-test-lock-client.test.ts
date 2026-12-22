import { expect, test } from 'bun:test';
import { createTestLockClient } from './create-test-lock-client';

function setupTest() {
  const salt = new Uint8Array(32).fill(4).toBase64({ alphabet: 'base64url', omitPadding: true });

  const prfOutput = new Uint8Array(32)
    .fill(9)
    .toBase64({ alphabet: 'base64url', omitPadding: true });

  return { salt, prfOutput, code: new Uint8Array(32).fill(6) };
}

test('it makes a public key that imports as an RSA-OAEP key of 3072 bits', async () => {
  const lock = await createTestLockClient();

  const key = await crypto.subtle.importKey(
    'spki',
    Uint8Array.fromBase64(lock.publicKey, { alphabet: 'base64url' }),
    { name: 'RSA-OAEP', hash: 'SHA-256' },
    true,
    ['encrypt'],
  );

  expect(key.algorithm).toMatchObject({ name: 'RSA-OAEP', modulusLength: 3072 });
});

test('it opens a copy with the PRF output, the salt and the credential that wrapped it', async () => {
  const ctx = setupTest();

  const lock = await createTestLockClient();

  const wrap = { prfOutput: ctx.prfOutput, salt: ctx.salt, credentialID: 'credential-plum' };

  const wrapped = await lock.wrapCopy(wrap);
  const opened = await lock.openCopy(wrapped, wrap);

  expect(opened).toBe(lock.privateKey);
});

test('it fails to open a copy as another credential', async () => {
  const ctx = setupTest();

  const lock = await createTestLockClient();

  const wrap = { prfOutput: ctx.prfOutput, salt: ctx.salt, credentialID: 'credential-plum' };

  const wrapped = await lock.wrapCopy(wrap);

  const opened = lock.openCopy(wrapped, { ...wrap, credentialID: 'credential-pear' });

  await expect(opened).rejects.toThrow();
});

test('it opens a recovery copy with the code and the salt that wrapped it', async () => {
  const ctx = setupTest();

  const lock = await createTestLockClient();
  const wrapped = await lock.wrapRecoveryCopy({ code: ctx.code, salt: ctx.salt });
  const opened = await lock.openRecoveryCopy(wrapped, { code: ctx.code, salt: ctx.salt });

  expect(opened).toBe(lock.privateKey);
});

test('it fails to open a recovery copy with another code', async () => {
  const ctx = setupTest();

  const lock = await createTestLockClient();
  const wrapped = await lock.wrapRecoveryCopy({ code: ctx.code, salt: ctx.salt });

  const opened = lock.openRecoveryCopy(wrapped, {
    code: new Uint8Array(32).fill(7),
    salt: ctx.salt,
  });

  await expect(opened).rejects.toThrow();
});

test('it wraps a copy in an envelope that the contract accepts', async () => {
  const ctx = setupTest();

  const lock = await createTestLockClient();

  const wrapped = await lock.wrapCopy({
    prfOutput: ctx.prfOutput,
    salt: ctx.salt,
    credentialID: 'credential-plum',
  });

  expect(wrapped).toMatch(/^[A-Za-z0-9_-]{64,4096}$/u);
});
