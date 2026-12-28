import { expect, test } from 'bun:test';
import { openSealedValue } from '@heynixie/secrets/test-utils';
import invariant from 'tiny-invariant';
import { buildEarlierLock } from './build-earlier-lock.ts';
import { createTestLockClient } from './create-test-lock-client.ts';

test('it seals a value that its recovery code opens', () => {
  const earlier = buildEarlierLock();
  const client = createTestLockClient();
  const recovery = { kind: 'recovery', code: earlier.code } as const;
  const privateKey = client.openCopy(earlier.lock.recoveryCopy, recovery, earlier.lock.salt);

  invariant(privateKey, 'the code opens the recovery copy');

  const key = client.openSealedKey(earlier.sealed.key, privateKey);

  invariant(key !== null, 'the private half opens the key of the entry');

  const value = openSealedValue(Buffer.from(key, 'base64url'), {
    text: earlier.sealed.value,
    boundTo: earlier.sealed.boundTo,
  });

  expect(value).toBe('sow-deep-at-dawn-7');
});
