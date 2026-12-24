import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { createLockKeyPair } from './cipher/create-lock-key-pair.ts';
import { deriveWrapKey } from './cipher/derive-wrap-key.ts';
import { openLockCopy } from './cipher/open-lock-copy.ts';
import { createLockCopy } from './create-lock-copy.ts';

test('it makes a copy for a passkey that opens with what the passkey derived', async () => {
  const salt = 'c2FsdC1vZi10aGUtdmF1bHQ';

  const pair = await createLockKeyPair();

  const copy = await createLockCopy(pair.privateKey, {
    material: new Uint8Array(32).fill(7),
    salt,
    credentialID: 'cred-desk',
    publicKey: pair.publicKey,
  });

  invariant(copy !== null);

  const key = await deriveWrapKey(new Uint8Array(32).fill(7), salt, 'copy');
  const opened = await openLockCopy(copy, key, 'cred-desk');

  expect(opened).toStrictEqual(pair.privateKey);
});

test('it makes a recovery copy that opens with the bytes of the recovery code', async () => {
  const salt = 'c2FsdC1vZi10aGUtdmF1bHQ';

  const pair = await createLockKeyPair();

  const copy = await createLockCopy(pair.privateKey, {
    material: new Uint8Array(32).fill(9),
    salt,
    credentialID: null,
    publicKey: pair.publicKey,
  });

  invariant(copy !== null);

  const key = await deriveWrapKey(new Uint8Array(32).fill(9), salt, 'recovery');
  const opened = await openLockCopy(copy, key, 'recovery');

  expect(opened).toStrictEqual(pair.privateKey);
});

test('it returns null when the private half belongs to another public key', async () => {
  const pair = await createLockKeyPair();
  const other = await createLockKeyPair();

  const copy = await createLockCopy(other.privateKey, {
    material: new Uint8Array(32).fill(7),
    salt: 'c2FsdC1vZi10aGUtdmF1bHQ',
    credentialID: 'cred-desk',
    publicKey: pair.publicKey,
  });

  expect(copy).toBeNull();
});
