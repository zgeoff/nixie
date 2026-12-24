import { expect, test } from 'bun:test';
import { createLockKeyPair } from './create-lock-key-pair.ts';
import { probeLockKeyPair } from './probe-lock-key-pair.ts';

test('it makes a private half that opens what is sealed to its public half', async () => {
  const pair = await createLockKeyPair();
  const isPair = await probeLockKeyPair(pair.privateKey, pair.publicKey);

  expect(isPair).toBeTrue();
});

test('it makes an RSA public key of 3072 bits', async () => {
  const pair = await createLockKeyPair();

  const sealer = await crypto.subtle.importKey(
    'spki',
    Uint8Array.fromBase64(pair.publicKey, { alphabet: 'base64url' }),
    { name: 'RSA-OAEP', hash: 'SHA-256' },
    true,
    ['encrypt'],
  );

  expect(sealer.algorithm).toMatchObject({ name: 'RSA-OAEP', modulusLength: 3072 });
});
