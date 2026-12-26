import { expect, test } from 'bun:test';
import { buildV1Record } from '../test-utils/build-v1-record.ts';
import { collectUnkeyedForgets } from './collect-unkeyed-forgets.ts';

test.each([
  ['a finished legacy forget', [], [{ recordSequence: 2, sequence: 7, atMs: 7000 }], 7000],
  [
    'a finished record erasure',
    [
      {
        erasureID: 'e-1',
        kind: 'record',
        startedSequence: 5,
        finishedSequence: 6,
        finishedAtMs: 6000,
        keyIDs: [],
        keyThread: null,
        keyFamily: null,
        cleanupSequences: [],
        targetID: '2',
      },
    ],
    [],
    6000,
  ],
])(
  'it reads a record with no key that %s names as forgotten',
  (_case, erasures, legacyForgets, atMs) => {
    const forgets = collectUnkeyedForgets(
      [buildV1Record({ sequence: 2 })],
      erasures,
      legacyForgets,
    );

    expect(forgets.get(2)).toStrictEqual({ kind: 'forgotten', erasedAtMs: atMs });
  },
);

test('it leaves a record with no key that no forget names, and every keyed record, alone', () => {
  const forgets = collectUnkeyedForgets(
    [buildV1Record({ sequence: 2 }), buildV1Record({ sequence: 3, keyID: 'k-3' })],
    [],
    [{ recordSequence: 3, sequence: 7, atMs: 7000 }],
  );

  expect(forgets.size).toBe(0);
});
