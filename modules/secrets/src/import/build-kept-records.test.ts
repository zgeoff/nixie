import { expect, test } from 'bun:test';
import { createTestIDs } from '@heynixie/kernel/test-utils';
import { SecretRefusedError } from '../secret-refused-error.ts';
import { buildKeptRecords } from './build-kept-records.ts';
import type { EarlierSealed } from './types.ts';

function setupTest() {
  // 30 bytes, which end in no padding, so the padded form is another text for the same bytes.
  const plain = 'c293LWRlZXAtYXQtZGF3bi1hbmQtd2F0ZXItdGg';
  const sealed = { keyID: 'key-1', value: `${plain}=`, boundTo: 'entry-1' };

  return {
    plain,
    sealed,
    build: (given: EarlierSealed) =>
      buildKeptRecords({
        kept: [
          {
            feature: 'shed',
            type: 'password',
            label: 'Tide shop',
            sites: { origins: ['https://shop.test'], methods: [], placement: { kind: 'typed' } },
            sealed: given,
          },
        ],
        actorID: 'earlier-owner',
        atMs: 1000,
        newID: createTestIDs().uuid,
      }),
  };
}

test('it keeps each sealed text without the padding that an earlier nixie wrote', () => {
  const ctx = setupTest();
  const built = ctx.build(ctx.sealed);
  const same = ctx.build({ ...ctx.sealed, value: ctx.plain });
  const stored = built.records.find((record) => record.kind === 'secrets.secret-stored');

  expect({ clear: stored?.clear, content: stored?.content, records: built.records }).toStrictEqual({
    clear: {
      secret: { ref: expect.any(String), version: 1, change: 'created', keyID: 'key-1' },
    },
    content: {
      kind: 'present',
      payload: { sealed: { text: ctx.plain, boundTo: 'entry-1' }, label: 'Tide shop' },
    },
    records: same.records,
  });
});

test.each([
  ['value', 'c2hvcnQ'],
  ['value', 'not base64url!'],
  ['keyID', ''],
  ['boundTo', ''],
])('it refuses an entry whose %s is %p', (field, text) => {
  const ctx = setupTest();

  expect(() => ctx.build({ ...ctx.sealed, [field]: text })).toThrowWithMessage(
    SecretRefusedError,
    /“Tide shop” can’t come in, because what is sealed there can’t be read/u,
  );
});

test('it refuses a locked entry that would be sent in a request', () => {
  const ctx = setupTest();

  expect(() =>
    buildKeptRecords({
      kept: [
        {
          feature: 'shed',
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
      actorID: 'earlier-owner',
      atMs: 1000,
      newID: createTestIDs().uuid,
    }),
  ).toThrowWithMessage(SecretRefusedError, /“Tide shop” is locked/u);
});
