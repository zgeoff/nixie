import { expect, test } from 'bun:test';
import { createKeyPair } from '../create-key-pair.ts';
import { signBytes } from '../sign-bytes.ts';
import { isSignedBy } from './is-signed-by.ts';

test('it refuses a signature by another key, and one of other bytes', () => {
  const mine = createKeyPair();
  const other = createKeyPair();
  const bytes = Buffer.from('water the beans');
  const signature = signBytes(mine.privateKey, bytes);

  expect([
    isSignedBy(mine.publicKey, bytes, signature),
    isSignedBy(other.publicKey, bytes, signature),
    isSignedBy(mine.publicKey, Buffer.from('water the peas'), signature),
  ]).toStrictEqual([true, false, false]);
});
