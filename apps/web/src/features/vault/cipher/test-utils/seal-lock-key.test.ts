import { expect, test } from 'bun:test';
import { createLockKeyPair } from '../create-lock-key-pair.ts';
import { openSealedKey } from '../open-sealed-key.ts';
import { sealLockKey } from './seal-lock-key.ts';

test('it seals a key that the private half opens', async () => {
  const pair = await createLockKeyPair();
  const sealed = await sealLockKey(new Uint8Array(32), pair.publicKey);
  const opened = await openSealedKey(sealed, pair.privateKey);

  expect(opened).toBe('AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA');
});
