import { expect, test } from 'bun:test';
import { collectCaseDistinctNames } from './collect-case-distinct-names';

test.each([
  [
    ['tracker.item_get', 'time.now'],
    ['tracker.item_get', 'time.now'],
  ],
  [
    ['tracker.item_get', 'tracker.Item_Get', 'time.now'],
    ['tracker.Item_Get', 'time.now'],
  ],
  [
    ['tracker.Item_Get', 'time.now', 'tracker.item_get'],
    ['tracker.Item_Get', 'time.now'],
  ],
])('it keeps of %p only the names %p', (names, kept) => {
  expect(collectCaseDistinctNames(names)).toStrictEqual(kept);
});
