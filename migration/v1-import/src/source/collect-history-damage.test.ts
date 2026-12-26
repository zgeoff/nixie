import { expect, test } from 'bun:test';
import { buildV1Record } from '../test-utils/build-v1-record.ts';
import { collectHistoryDamage } from './collect-history-damage.ts';

test('it finds nothing in records whose parents and attachments all line up', () => {
  const records = [
    buildV1Record({ sequence: 1, keyID: '6f1d3a52-6a4e-4a8b-9a63-0d6c1e7f2b10' }),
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
    [buildV1Record({ sequence: 1, keyID: '6f1d3a52-6a4e-4a8b-9a63-0d6c1e7f2b10' })],
    [{ sequence: 9, position: 0, sealed: new Uint8Array([1]) }],
  ],
  [
    'an attachment on a record with no key',
    [buildV1Record({ sequence: 1 })],
    [{ sequence: 1, position: 0, sealed: new Uint8Array([1]) }],
  ],
  [
    'a gap in attachment positions',
    [buildV1Record({ sequence: 1, keyID: '6f1d3a52-6a4e-4a8b-9a63-0d6c1e7f2b10' })],
    [{ sequence: 1, position: 1, sealed: new Uint8Array([1]) }],
  ],
  ['sealed content with no key', [buildV1Record({ sequence: 1, sealed: new Uint8Array([1]) })], []],
  ['a payload that is not JSON', [buildV1Record({ sequence: 1, payload: '{' })], []],
  ['a payload that is a list', [buildV1Record({ sequence: 1, payload: '[]' })], []],
  ['a decision that is not JSON', [buildV1Record({ sequence: 1, decision: 'SYNTH' })], []],
  ['a thread outside v1 format', [buildV1Record({ sequence: 1, thread: 'SYNTH free text' })], []],
  [
    'a payload number too large for JSON',
    [buildV1Record({ sequence: 1, payload: '{"n":1e400}' })],
    [],
  ],
  [
    'a decision number too large for JSON',
    [buildV1Record({ sequence: 1, decision: '{"n":[-1e999]}' })],
    [],
  ],
  [
    'a payload nested past the limit',
    [buildV1Record({ sequence: 1, payload: `${'{"a":'.repeat(150)}1${'}'.repeat(150)}` })],
    [],
  ],
])('it refuses %s as damage', (_case, records, attachments) => {
  expect(collectHistoryDamage(records, attachments)).toMatchObject([{ code: 'source-damaged' }]);
});

test('it walks a very deeply nested payload without exhausting the stack, and never quotes it', () => {
  const payload = `${'{"a":'.repeat(50_000)}"SYNTH-deep"${'}'.repeat(50_000)}`;
  const found = collectHistoryDamage([buildV1Record({ sequence: 1, payload })], []);

  expect(found).toMatchObject([{ code: 'source-damaged' }]);
  expect(JSON.stringify(found)).not.toContain('SYNTH');
});

test.each([
  [90, []],
  [91, [{ code: 'source-damaged' }]],
])('it accepts a payload nested %d levels only up to the limit', (levels, expected) => {
  const payload = `${'{"a":'.repeat(levels - 1)}{}${'}'.repeat(levels - 1)}`;

  expect(collectHistoryDamage([buildV1Record({ sequence: 1, payload })], [])).toMatchObject(
    expected,
  );
});
