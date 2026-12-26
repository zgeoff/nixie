import { expect, test } from 'bun:test';
import { collectStarts } from './collect-starts.ts';

test.each([
  {
    name: 'the earliest due that fit, whatever another lane holds',
    due: [
      { sendID: 'a', lane: 'post', atOnce: 2 },
      { sendID: 'b', lane: 'post', atOnce: 2 },
      { sendID: 'c', lane: 'post', atOnce: 2 },
      { sendID: 'd', lane: 'shop', atOnce: 2 },
    ],
    running: [{ lane: 'post', atOnce: 2 }],
    starts: ['a', 'd'],
  },
  {
    name: 'as many as the smallest number in the lane allows',
    due: [
      { sendID: 'a', lane: 'post', atOnce: 4 },
      { sendID: 'b', lane: 'post', atOnce: 1 },
    ],
    running: [],
    starts: ['a'],
  },
  {
    name: 'none beside one that runs under a smaller number',
    due: [{ sendID: 'a', lane: 'post', atOnce: 4 }],
    running: [{ lane: 'post', atOnce: 1 }],
    starts: [],
  },
])('it starts $name', (row) => {
  expect(collectStarts(row.due, row.running)).toStrictEqual([...row.starts]);
});
