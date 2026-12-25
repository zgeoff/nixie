import { expect, test } from 'bun:test';
import { pickOwnCounts } from './pick-own-counts.ts';

test('it leaves out of each count what the tasks below did', () => {
  const own = pickOwnCounts(
    new Map([
      ['top', 6],
      ['middle', 5],
      ['bottom', 3],
      ['other', 2],
    ]),
    [
      { task_id: 'middle', started_by: 'top' },
      { task_id: 'bottom', started_by: 'middle' },
      { task_id: 'idle', started_by: 'other' },
    ],
  );

  expect([...own]).toStrictEqual([
    ['top', 1],
    ['middle', 2],
    ['bottom', 3],
    ['other', 2],
  ]);
});
