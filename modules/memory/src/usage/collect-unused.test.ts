import { expect, test } from 'bun:test';
import { buildMockLabelRow } from '../test-utils/build-mock-label-row.ts';
import { collectUnused } from './collect-unused.ts';

test('it lists the items that never came up first, then those that came up longest ago, and no new or recent one', () => {
  const counts = { searches: 1, triggers: 0, related: 0, named: 0, first_at_ms: 1 };

  const unused = collectUnused(
    [
      buildMockLabelRow({ itemID: 'long-ago', createdSeq: 1 }),
      buildMockLabelRow({ itemID: 'longer-ago', createdSeq: 2 }),
      buildMockLabelRow({ itemID: 'recent', createdSeq: 3 }),
      buildMockLabelRow({ itemID: 'never', createdSeq: 4 }),
      buildMockLabelRow({ itemID: 'new', createdSeq: 5, createdAtMs: 200 }),
    ],
    new Map([
      ['long-ago', { ...counts, item_id: 'long-ago', last_at_ms: 50 }],
      ['longer-ago', { ...counts, item_id: 'longer-ago', last_at_ms: 40 }],
      ['recent', { ...counts, item_id: 'recent', last_at_ms: 150 }],
    ]),
    100,
  );

  expect(unused.map((item) => item.row.itemID)).toStrictEqual(['never', 'longer-ago', 'long-ago']);
});
