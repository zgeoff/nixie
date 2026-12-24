import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { openLockedValue } from '../../lock/cipher/open-locked-value.ts';
import { createTestLockClient } from '../../lock/cipher/test-utils/create-test-lock-client.ts';
import { buildEarlierLock } from './build-earlier-lock.ts';

test('it seals a value that its recovery code opens', () => {
  const earlier = buildEarlierLock();
  const client = createTestLockClient();

  invariant(earlier.lock.recoveryCopy !== null && earlier.sealed.key !== null);

  const recovery = { kind: 'recovery', code: earlier.code } as const;
  const privateKey = client.openCopy(earlier.lock.recoveryCopy, recovery, earlier.lock.salt);

  invariant(privateKey, 'the code opens the recovery copy');

  const key = client.openSealedKey(earlier.sealed.key, privateKey);

  invariant(key !== null, 'the private half opens the key of the entry');

  const value = openLockedValue(Buffer.from(key, 'base64url'), {
    sealed: earlier.sealed.value,
    boundTo: earlier.sealed.boundTo,
  });

  expect(value).toBe('sow-deep-at-dawn-7');
});
