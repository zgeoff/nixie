import { expect, test } from 'bun:test';
import { openSealedValue } from '@heynixie/secrets/test-utils';
import invariant from 'tiny-invariant';
import { buildSavedLock } from './build-saved-lock.ts';
import { createTestLockClient } from './create-test-lock-client.ts';

test('it seals a value that its recovery code opens', () => {
  const saved = buildSavedLock();
  const client = createTestLockClient();
  const recovery = { kind: 'recovery', code: saved.code } as const;
  const privateKey = client.openCopy(saved.lock.recoveryCopy, recovery, saved.lock.salt);

  invariant(privateKey, 'the code opens the recovery copy');

  const key = client.openSealedKey(saved.sealed.key, privateKey);

  invariant(key !== null, 'the private half opens the key of the entry');

  const value = openSealedValue(Buffer.from(key, 'base64url'), {
    text: saved.sealed.value,
    boundTo: saved.sealed.boundTo,
  });

  expect(value).toBe('sow-deep-at-dawn-7');
});
