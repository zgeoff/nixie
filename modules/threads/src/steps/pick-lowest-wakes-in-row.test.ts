import { expect, test } from 'bun:test';
import { pickLowestWakesInRow } from './pick-lowest-wakes-in-row.ts';

test.each([
  ['null when nothing woke the step', null, [], null],
  [
    'the lowest count of the messages that woke the step',
    null,
    [
      { wakes: 1, wakes_in_row: 3 },
      { wakes: 1, wakes_in_row: 1 },
    ],
    1,
  ],
  ['the count the step already answers when it is lower', 2, [{ wakes: 1, wakes_in_row: 5 }], 2],
  [
    'no count of a message that did not wake the thread',
    null,
    [
      { wakes: 0, wakes_in_row: 0 },
      { wakes: 1, wakes_in_row: 4 },
    ],
    4,
  ],
] as const)('#pickLowestWakesInRow picks %s', (_case, current, taken, expected) => {
  expect(pickLowestWakesInRow(current, taken)).toBe(expected);
});
