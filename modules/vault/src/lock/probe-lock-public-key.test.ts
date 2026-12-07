import { expect, test } from 'bun:test';
import { probeLockPublicKey } from './probe-lock-public-key';

function setupTest() {
  return {
    readRSAPublicKey: async (modulusLength: number) => {
      const pair = await crypto.subtle.generateKey(
        {
          name: 'RSA-OAEP',
          modulusLength,
          publicExponent: new Uint8Array([1, 0, 1]),
          hash: 'SHA-256',
        },
        true,
        ['encrypt', 'decrypt'],
      );

      const spki = await crypto.subtle.exportKey('spki', pair.publicKey);

      return new Uint8Array(spki).toBase64({ alphabet: 'base64url', omitPadding: true });
    },
    readECPublicKey: async () => {
      const pair = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, [
        'deriveKey',
      ]);

      const spki = await crypto.subtle.exportKey('spki', pair.publicKey);

      return new Uint8Array(spki).toBase64({ alphabet: 'base64url', omitPadding: true });
    },
  };
}

test('it accepts an RSA public key of 3072 bits', async () => {
  const ctx = setupTest();

  const publicKey = await ctx.readRSAPublicKey(3072);
  const isAccepted = await probeLockPublicKey(publicKey);

  expect(isAccepted).toBeTrue();
});

test('it refuses an RSA public key of 2048 bits', async () => {
  const ctx = setupTest();

  const publicKey = await ctx.readRSAPublicKey(2048);
  const isAccepted = await probeLockPublicKey(publicKey);

  expect(isAccepted).toBeFalse();
});

test('it refuses a public key on an elliptic curve', async () => {
  const ctx = setupTest();

  const publicKey = await ctx.readECPublicKey();
  const isAccepted = await probeLockPublicKey(publicKey);

  expect(isAccepted).toBeFalse();
});

test.each(['A'.repeat(563), 'not base64url!'])('it refuses the text %s', async (text) => {
  const isAccepted = await probeLockPublicKey(text);

  expect(isAccepted).toBeFalse();
});
