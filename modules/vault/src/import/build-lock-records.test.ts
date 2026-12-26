import { expect, test } from 'bun:test';
import { createTestIDs } from '@heynixie/kernel/test-utils';
import { SecretRefusedError } from '@heynixie/secrets';
import { createTestLockClient } from '../lock/cipher/test-utils/create-test-lock-client.ts';
import { buildLockRecords } from './build-lock-records.ts';
import { buildEarlierLock } from './test-utils/build-earlier-lock.ts';
import type { ImportedCopy, ImportedLock } from './types.ts';

function setupTest() {
  const earlier = buildEarlierLock();

  return {
    ...earlier,
    build: (
      keys: readonly (string | null)[],
      lock: ImportedLock | null,
      copies: readonly ImportedCopy[] = [],
    ) =>
      buildLockRecords({
        lock,
        copies,
        keys: keys.map((key) => ({ label: 'Tide shop', key })),
        actorID: 'earlier-owner',
        atMs: 1000,
        newID: createTestIDs().uuid,
      }),
  };
}

test('it keeps the pair, its recovery copy and the key of each locked secret, without padding', () => {
  const ctx = setupTest();
  const built = ctx.build([ctx.sealed.key], ctx.lock);
  const padded = ctx.build([ctx.sealed.key], { ...ctx.lock, salt: `${ctx.lock.salt}=` });

  expect({ keyIDs: built.keyIDs, kinds: built.records.map((record) => record.kind) }).toStrictEqual(
    {
      keyIDs: [expect.any(String)],
      kinds: ['vault.lock-set-up', 'vault.recovery-copy-set', 'vault.lock-made'],
    },
  );

  expect(padded.records).toStrictEqual(built.records);
});

test('it brings no lock and no copy when nothing is locked', () => {
  const ctx = setupTest();
  const copies = [{ passkeyID: 'fern', copy: 'A'.repeat(64) }];

  expect(ctx.build([], ctx.lock, copies)).toStrictEqual({ keyIDs: [], records: [] });
});

test('it brings the copy of each passkey without padding, and leaves out one that it can’t read', () => {
  const ctx = setupTest();

  const built = ctx.build([ctx.sealed.key], ctx.lock, [
    { passkeyID: 'fern', copy: `${'A'.repeat(66)}==` },
    { passkeyID: 'moss', copy: 'c2hvcnQ' },
  ]);

  const copies = built.records.filter((record) => record.kind === 'vault.lock-copy-added');

  expect(copies.map((record) => [record.clear, record.content])).toStrictEqual([
    [{ passkeyID: 'fern' }, { kind: 'present', payload: { copy: 'A'.repeat(66) } }],
  ]);
});

test('it refuses a locked entry that only a passkey of the earlier nixie opens', () => {
  const ctx = setupTest();

  expect(() => ctx.build([null], ctx.lock)).toThrowWithMessage(
    SecretRefusedError,
    /“Tide shop” can’t come in, because no recovery code opens its lock/u,
  );
});

test('it refuses a lock whose public key is too short', () => {
  const ctx = setupTest();
  const short = createTestLockClient(2048).publicKey;

  expect(() => ctx.build([ctx.sealed.key], { ...ctx.lock, publicKey: short })).toThrowWithMessage(
    SecretRefusedError,
    /“Tide shop” can’t come in, because the public key of its lock/u,
  );
});

test.each(['c2hvcnQ', 'not base64url!'])('it refuses an entry whose key is %p', (key) => {
  const ctx = setupTest();

  expect(() => ctx.build([key], ctx.lock)).toThrowWithMessage(
    SecretRefusedError,
    /“Tide shop” can’t come in, because what is sealed there can’t be read/u,
  );
});

test.each([
  ['salt', ''],
  ['recoveryCopy', 'c2hvcnQ'],
])('it refuses a lock whose %s is %p', (field, text) => {
  const ctx = setupTest();

  expect(() => ctx.build([ctx.sealed.key], { ...ctx.lock, [field]: text })).toThrowWithMessage(
    SecretRefusedError,
    /“Tide shop” can’t come in, because the recovery copy of its lock can’t be read/u,
  );
});
