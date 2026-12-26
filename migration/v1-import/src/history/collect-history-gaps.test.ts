import { expect, test } from 'bun:test';
import { buildV1Record } from '../test-utils/build-v1-record.ts';
import { collectHistoryGaps } from './collect-history-gaps.ts';

test('#collectHistoryGaps lists a record whose key is lost apart from one v1 forgot', () => {
  const records = [
    buildV1Record({ sequence: 1, kind: 'owner_message', keyID: 'k-1' }),
    buildV1Record({ sequence: 2, kind: 'owner_message', keyID: 'k-2' }),
  ];

  expect(
    collectHistoryGaps(
      records,
      new Map([
        [1, { kind: 'lost' }],
        [2, { kind: 'forgotten', erasedAtMs: 5000 }],
      ]),
    ),
  ).toStrictEqual({ missingKeys: [{ sequence: 1, kind: 'owner_message' }], unrecognisedKinds: [] });
});

test('#collectHistoryGaps lists a record of a kind no supported v1 release registers', () => {
  const records = [
    buildV1Record({ sequence: 3, kind: 'owner_message' }),
    buildV1Record({ sequence: 4, kind: 'synthetic.later_kind' }),
  ];

  expect(collectHistoryGaps(records, new Map())).toStrictEqual({
    missingKeys: [],
    unrecognisedKinds: [{ sequence: 4, kind: 'synthetic.later_kind' }],
  });
});
