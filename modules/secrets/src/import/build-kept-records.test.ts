import { expect, test } from 'bun:test';
import { createTestIDs } from '@heynixie/kernel/test-utils';
import { createTestLockClient } from '../lock/cipher/test-utils/create-test-lock-client.ts';
import { SecretRefusedError } from '../secret-refused-error.ts';
import { buildKeptRecords } from './build-kept-records.ts';
import { buildEarlierLock } from './test-utils/build-earlier-lock.ts';
import type { ImportedLock, SealedByLock } from './types.ts';

function setupTest() {
  const earlier = buildEarlierLock();

  return {
    ...earlier,
    build: (sealed: SealedByLock, lock: ImportedLock | null) =>
      buildKeptRecords({
        kept: [
          {
            feature: 'vault',
            type: 'password',
            label: 'Tide shop',
            sites: { origins: ['https://shop.test'], methods: [], placement: { kind: 'typed' } },
            sealed,
          },
        ],
        lock,
        actorID: 'earlier-owner',
        atMs: 1000,
        newID: createTestIDs().uuid,
      }),
  };
}

test('it keeps each sealed text without the padding that an earlier nixie wrote', () => {
  const ctx = setupTest();
  const plain = ctx.sealed.value.replaceAll('=', '');
  const built = ctx.build(ctx.sealed, ctx.lock);
  const same = ctx.build({ ...ctx.sealed, value: plain }, ctx.lock);
  const stored = built.records.find((record) => record.kind === 'secrets.secret-stored');

  expect([plain === ctx.sealed.value, stored?.content, built.records]).toStrictEqual([
    false,
    {
      kind: 'present',
      payload: {
        locked: { sealed: plain, boundTo: ctx.sealed.boundTo },
        label: 'Tide shop',
      },
    },
    same.records,
  ]);
});

test('it brings no lock when nothing is locked', () => {
  const ctx = setupTest();

  const built = buildKeptRecords({
    kept: [],
    lock: ctx.lock,
    actorID: 'earlier-owner',
    atMs: 1000,
    newID: createTestIDs().uuid,
  });

  expect(built).toStrictEqual({ refs: [], records: [] });
});

test('it refuses a locked entry that only a passkey of the earlier nixie opens', () => {
  const ctx = setupTest();

  expect(() => ctx.build({ ...ctx.sealed, key: null }, ctx.lock)).toThrowWithMessage(
    SecretRefusedError,
    /“Tide shop” can’t come in, because no recovery code opens its lock/u,
  );
});

test('it refuses a lock whose public key is too short', () => {
  const ctx = setupTest();
  const short = createTestLockClient(2048).publicKey;

  expect(() => ctx.build(ctx.sealed, { ...ctx.lock, publicKey: short })).toThrowWithMessage(
    SecretRefusedError,
    /“Tide shop” can’t come in, because the public key of its lock/u,
  );
});

test.each([
  ['value', 'c2hvcnQ'],
  ['value', 'not base64url!'],
  ['key', 'c2hvcnQ'],
  ['boundTo', ''],
])('it refuses an entry whose %s is %p', (field, text) => {
  const ctx = setupTest();

  expect(() => ctx.build({ ...ctx.sealed, [field]: text }, ctx.lock)).toThrowWithMessage(
    SecretRefusedError,
    /“Tide shop” can’t come in, because what is sealed there can’t be read/u,
  );
});

test.each([
  ['salt', ''],
  ['recoveryCopy', 'c2hvcnQ'],
])('it refuses a lock whose %s is %p', (field, text) => {
  const ctx = setupTest();

  expect(() => ctx.build(ctx.sealed, { ...ctx.lock, [field]: text })).toThrowWithMessage(
    SecretRefusedError,
    /“Tide shop” can’t come in, because the recovery copy of its lock can’t be read/u,
  );
});

test('it refuses a locked entry that would be sent in a request', () => {
  const ctx = setupTest();

  expect(() =>
    buildKeptRecords({
      kept: [
        {
          feature: 'vault',
          type: 'password',
          label: 'Tide shop',
          sites: {
            origins: ['https://shop.test'],
            methods: ['GET'],
            placement: { kind: 'header', header: 'authorization', scheme: 'bearer' },
          },
          sealed: ctx.sealed,
        },
      ],
      lock: ctx.lock,
      actorID: 'earlier-owner',
      atMs: 1000,
      newID: createTestIDs().uuid,
    }),
  ).toThrowWithMessage(SecretRefusedError, /“Tide shop” is locked/u);
});
