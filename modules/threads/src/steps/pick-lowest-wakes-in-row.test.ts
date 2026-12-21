import { expect, test } from 'bun:test';
import { pickLowestWakesInRow } from './pick-lowest-wakes-in-row.ts';

test.each([
  ['null when nothing woke the step', null, [], null],
  [
    'the message with the lowest count among those that woke the step',
    null,
    [
      { message_id: 'm-1', type: 'desk.text', wakes_in_row: 3 },
      { message_id: 'm-2', type: 'threads.text', wakes_in_row: 1 },
    ],
    { message_id: 'm-2', type: 'threads.text', wakes_in_row: 1 },
  ],
  [
    'the earlier message of two with the same count',
    null,
    [
      { message_id: 'm-1', type: 'threads.wakeLimitReached', wakes_in_row: 4 },
      { message_id: 'm-2', type: 'threads.text', wakes_in_row: 4 },
    ],
    { message_id: 'm-1', type: 'threads.wakeLimitReached', wakes_in_row: 4 },
  ],
  [
    'the later notice of the wake limit over an earlier message with the same count',
    null,
    [
      { message_id: 'm-1', type: 'threads.text', wakes_in_row: 4 },
      { message_id: 'm-2', type: 'threads.wakeLimitReached', wakes_in_row: 4 },
    ],
    { message_id: 'm-2', type: 'threads.wakeLimitReached', wakes_in_row: 4 },
  ],
  [
    'the message a cut step answered when its count is lower',
    { message_id: 'm-1', type: 'threads.wakeLimitReached', wakes_in_row: 2 },
    [{ message_id: 'm-2', type: 'threads.text', wakes_in_row: 5 }],
    { message_id: 'm-1', type: 'threads.wakeLimitReached', wakes_in_row: 2 },
  ],
  [
    'the message a cut step answered when the counts are the same',
    { message_id: 'm-1', type: 'threads.wakeLimitReached', wakes_in_row: 4 },
    [{ message_id: 'm-2', type: 'threads.text', wakes_in_row: 4 }],
    { message_id: 'm-1', type: 'threads.wakeLimitReached', wakes_in_row: 4 },
  ],
] as const)('#pickLowestWakesInRow picks %s', (_case, current, waking, expected) => {
  expect(pickLowestWakesInRow(current, waking)).toStrictEqual(expected);
});
