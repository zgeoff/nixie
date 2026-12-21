import { expect, test } from 'bun:test';
import { pickLowestWakesInRow } from './pick-lowest-wakes-in-row.ts';

test.each([
  ['null when nothing woke the step', null, [], null],
  [
    'the message with the lowest count among those that woke the step',
    null,
    [
      { type: 'desk.text', wakes_in_row: 3 },
      { type: 'threads.text', wakes_in_row: 1 },
    ],
    { type: 'threads.text', wakes_in_row: 1 },
  ],
  [
    'the message the step already answers when its count is lower',
    { type: 'threads.wakeLimitReached', wakes_in_row: 2 },
    [{ type: 'threads.text', wakes_in_row: 5 }],
    { type: 'threads.wakeLimitReached', wakes_in_row: 2 },
  ],
  [
    'the message the step already answers when the counts are the same',
    { type: 'threads.wakeLimitReached', wakes_in_row: 4 },
    [{ type: 'threads.text', wakes_in_row: 4 }],
    { type: 'threads.wakeLimitReached', wakes_in_row: 4 },
  ],
] as const)('#pickLowestWakesInRow picks %s', (_case, current, waking, expected) => {
  expect(pickLowestWakesInRow(current, waking)).toStrictEqual(expected);
});
