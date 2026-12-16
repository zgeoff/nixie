import { expect, test } from 'bun:test';
import { buildV1Record } from '../test-utils/build-v1-record.ts';
import { collectHistoryDamage } from './collect-history-damage.ts';

test('it finds nothing in records whose parents and attachments all line up', () => {
  const records = [
    buildV1Record({ sequence: 1, keyID: 'k-1' }),
    buildV1Record({ sequence: 2, parent: 1 }),
  ];

  const attachments = [
    { sequence: 1, position: 0, sealed: new Uint8Array([1]) },
    { sequence: 1, position: 1, sealed: new Uint8Array([2]) },
  ];

  expect(collectHistoryDamage(records, attachments)).toStrictEqual([]);
});

test.each([
  ['a dangling parent', [buildV1Record({ sequence: 2, parent: 1 })], []],
  [
    'an attachment with no record',
    [buildV1Record({ sequence: 1, keyID: 'k-1' })],
    [{ sequence: 9, position: 0, sealed: new Uint8Array([1]) }],
  ],
  [
    'an attachment on a record with no key',
    [buildV1Record({ sequence: 1 })],
    [{ sequence: 1, position: 0, sealed: new Uint8Array([1]) }],
  ],
  [
    'a gap in attachment positions',
    [buildV1Record({ sequence: 1, keyID: 'k-1' })],
    [{ sequence: 1, position: 1, sealed: new Uint8Array([1]) }],
  ],
])('it refuses %s as damage', (_case, records, attachments) => {
  expect(collectHistoryDamage(records, attachments)).toMatchObject([{ code: 'source-damaged' }]);
});
