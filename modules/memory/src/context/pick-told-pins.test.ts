import { expect, test } from 'bun:test';
import { pickToldPins } from './pick-told-pins.ts';

test.each([
  {
    name: 'no mark says that the pins were told',
    marks: ['memory:a@1', 'memory-pinned:a@1'],
    told: null,
  },
  { name: 'the thread was told that nothing is pinned', marks: ['memory-pinned:all@0'], told: [] },
  {
    name: 'an item was pinned, unpinned and pinned again',
    marks: [
      'memory-pinned:all@0',
      'memory-pinned:a@1',
      'memory-pinned:a@0',
      'memory-pinned:b@3',
      'memory-pinned:a@2',
    ],
    told: [
      { itemID: 'a', version: 2 },
      { itemID: 'b', version: 3 },
    ],
  },
  {
    name: 'the words of one item would not open',
    marks: ['memory-pinned:all@0', 'memory-pinned:a@1', 'memory-pinned-unread:a@1'],
    told: [{ itemID: 'a', version: 1, isUnread: true }],
  },
  {
    name: 'an item was unpinned last',
    marks: ['memory-pinned:all@0', 'memory-pinned:a@1', 'memory-pinned:a@0'],
    told: [],
  },
  {
    name: 'the pins were told again in full',
    marks: ['memory-pinned:all@0', 'memory-pinned:a@1', 'memory-pinned:all@0', 'memory-pinned:b@1'],
    told: [{ itemID: 'b', version: 1 }],
  },
])('it picks the pins a thread holds when $name', (row) => {
  expect(pickToldPins(row.marks)).toStrictEqual(row.told);
});
