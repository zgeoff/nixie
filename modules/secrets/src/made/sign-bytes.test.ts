import { expect, test } from 'bun:test';
import { createKeyPair } from './create-key-pair.ts';
import { signBytes } from './sign-bytes.ts';
import { isSignedBy } from './test-utils/is-signed-by.ts';

test('it signs with 64 raw bytes that the public half accepts', () => {
  const pair = createKeyPair();
  const bytes = Buffer.from('water the beans');
  const signature = signBytes(pair.privateKey, bytes);

  expect({
    isAccepted: isSignedBy(pair.publicKey, bytes, signature),
    length: signature.length,
  }).toStrictEqual({ isAccepted: true, length: 64 });
});
