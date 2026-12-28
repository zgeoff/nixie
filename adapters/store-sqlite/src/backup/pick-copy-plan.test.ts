import { expect, test } from 'bun:test';
import { pickCopyPlan } from './pick-copy-plan.ts';

test.each([
  {
    title: 'removes nothing when the copy and as much again fit exactly',
    freeBytes: 200,
    copies: [
      { name: 'newer', bytes: 80 },
      { name: 'older', bytes: 30 },
    ],
    expected: { kind: 'fits', removed: [] },
  },
  {
    title: 'removes the oldest copy alone when that makes the room',
    freeBytes: 170,
    copies: [
      { name: 'newer', bytes: 80 },
      { name: 'older', bytes: 30 },
    ],
    expected: { kind: 'fits', removed: [{ name: 'older', bytes: 30 }] },
  },
  {
    title: 'removes every copy when it takes them all',
    freeBytes: 90,
    copies: [
      { name: 'newer', bytes: 80 },
      { name: 'older', bytes: 30 },
    ],
    expected: {
      kind: 'fits',
      removed: [
        { name: 'older', bytes: 30 },
        { name: 'newer', bytes: 80 },
      ],
    },
  },
  {
    title: 'refuses when every copy gone leaves too little',
    freeBytes: 89,
    copies: [
      { name: 'newer', bytes: 80 },
      { name: 'older', bytes: 30 },
    ],
    expected: { kind: 'refused', neededBytes: 200, mostFreeBytes: 199 },
  },
  {
    title: 'refuses a full volume with no copy on it',
    freeBytes: 0,
    copies: [],
    expected: { kind: 'refused', neededBytes: 200, mostFreeBytes: 0 },
  },
] as const)('it $title', (row) => {
  expect(
    pickCopyPlan({ dataBytes: 100, freeBytes: row.freeBytes, copies: row.copies }),
  ).toStrictEqual(row.expected);
});
