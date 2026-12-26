import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { parseLockPublicKey } from '../parse-lock-public-key.ts';
import { sealLockKey } from '../seal-lock-key.ts';
import { createTestLockClient } from './create-test-lock-client.ts';

test('it opens a key that nixie sealed to its public half, from the copy of a passkey', () => {
  const client = createTestLockClient();
  const publicKey = parseLockPublicKey(client.publicKey);

  invariant(publicKey, 'nixie takes the public half');

  const key = crypto.getRandomValues(new Uint8Array(32));
  const holder = { kind: 'passkey', passkeyID: 'passkey-fern' } as const;
  const copy = client.sealCopy(client.privateKey, holder, 'c2FsdC1vZi1zaGVk');
  const privateKey = client.openCopy(copy, holder, 'c2FsdC1vZi1zaGVk');

  invariant(privateKey, 'the copy opens');

  const sealedKey = sealLockKey(key, publicKey.key);
  const opened = client.openSealedKey(sealedKey, privateKey);

  expect({ digest: client.publicKeyDigest, key: opened }).toStrictEqual({
    digest: publicKey.digest,
    key: Buffer.from(key).toString('base64url'),
  });
});

test.each([
  {
    title: 'another code',
    holder: { kind: 'recovery', code: 'code-reed' },
    salt: 'c2FsdC1vZi1zaGVk',
  },
  {
    title: 'a passkey',
    holder: { kind: 'passkey', passkeyID: 'code-moss' },
    salt: 'c2FsdC1vZi1zaGVk',
  },
  {
    title: 'another salt',
    holder: { kind: 'recovery', code: 'code-moss' },
    salt: 'c2FsdC1vZi1iYXJu',
  },
] as const)('it opens a recovery copy for no $title', (row) => {
  const client = createTestLockClient();
  const code = { kind: 'recovery', code: 'code-moss' } as const;
  const copy = client.sealCopy(client.privateKey, code, 'c2FsdC1vZi1zaGVk');

  expect(client.openCopy(copy, row.holder, row.salt)).toBeNull();
});

test('it gives 4 clients created in a row a key pair each', () => {
  const digests = [
    createTestLockClient().publicKeyDigest,
    createTestLockClient().publicKeyDigest,
    createTestLockClient().publicKeyDigest,
    createTestLockClient().publicKeyDigest,
  ];

  expect(new Set(digests).size).toBe(4);
});

test('it opens no key that was sealed to another pair', () => {
  const client = createTestLockClient();
  const other = createTestLockClient();
  const publicKey = parseLockPublicKey(other.publicKey);

  invariant(publicKey, 'nixie takes the public half');

  const sealedKey = sealLockKey(new Uint8Array(32), publicKey.key);

  expect(client.openSealedKey(sealedKey, client.privateKey)).toBeNull();
});
