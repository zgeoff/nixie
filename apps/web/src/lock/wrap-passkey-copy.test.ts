import { expect, test } from 'bun:test';
import { deriveWrapKey } from './derive-wrap-key';
import { openLockCopy } from './open-lock-copy';
import { wrapPasskeyCopy } from './wrap-passkey-copy';

async function setupTest() {
  const algorithm = {
    name: 'RSA-OAEP',
    modulusLength: 2048,
    publicExponent: new Uint8Array([1, 0, 1]),
    hash: 'SHA-256',
  };

  const pair = await crypto.subtle.generateKey(algorithm, true, ['encrypt', 'decrypt']);
  const other = await crypto.subtle.generateKey(algorithm, true, ['encrypt', 'decrypt']);
  const pkcs8 = await crypto.subtle.exportKey('pkcs8', pair.privateKey);
  const spki = await crypto.subtle.exportKey('spki', pair.publicKey);
  const otherSPKI = await crypto.subtle.exportKey('spki', other.publicKey);

  return {
    privateKey: new Uint8Array(pkcs8),
    publicKey: new Uint8Array(spki).toBase64({ alphabet: 'base64url', omitPadding: true }),
    otherPublicKey: new Uint8Array(otherSPKI).toBase64({
      alphabet: 'base64url',
      omitPadding: true,
    }),
    salt: 'c2FsdC1vZi10aGUtdmF1bHQ',
    prfOutput: new Uint8Array(32).fill(7).toBase64({ alphabet: 'base64url' }),
  };
}

test('it returns a copy that the passkey PRF output and its credential open to the private key', async () => {
  const ctx = await setupTest();

  const copy = await wrapPasskeyCopy(ctx.privateKey, {
    credentialID: 'cred-phone',
    prfOutput: ctx.prfOutput,
    salt: ctx.salt,
    publicKey: ctx.publicKey,
  });

  const key = await deriveWrapKey(new Uint8Array(32).fill(7), ctx.salt, 'copy');
  const opened = await openLockCopy(copy ?? '', key, 'cred-phone');

  expect(opened).toStrictEqual(ctx.privateKey);
});

test('it returns null for a private key that does not belong to the lock public key', async () => {
  const ctx = await setupTest();

  const copy = await wrapPasskeyCopy(ctx.privateKey, {
    credentialID: 'cred-phone',
    prfOutput: ctx.prfOutput,
    salt: ctx.salt,
    publicKey: ctx.otherPublicKey,
  });

  expect(copy).toBeNull();
});
