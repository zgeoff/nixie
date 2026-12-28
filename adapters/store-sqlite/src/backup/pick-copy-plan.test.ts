import { expect, test } from 'bun:test';
import { pickCopyPlan } from './pick-copy-plan.ts';

test.each([
  {
    title: 'removes nothing when the copy and its upgrade fit exactly',
    freeBytes: 210,
    holdsJournals: false,
    copies: [
      { name: 'newer', bytes: 80 },
      { name: 'older', bytes: 30 },
    ],
    expected: { kind: 'fits', removed: [] },
  },
  {
    title: 'removes the oldest copy alone when that makes the room',
    freeBytes: 180,
    holdsJournals: false,
    copies: [
      { name: 'newer', bytes: 80 },
      { name: 'older', bytes: 30 },
    ],
    expected: { kind: 'fits', removed: [{ name: 'older', bytes: 30 }] },
  },
  {
    title: 'removes every copy when it takes them all',
    freeBytes: 100,
    holdsJournals: false,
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
    freeBytes: 99,
    holdsJournals: false,
    copies: [
      { name: 'newer', bytes: 80 },
      { name: 'older', bytes: 30 },
    ],
    expected: { kind: 'refused', neededBytes: 210, mostFreeBytes: 209 },
  },
  {
    title: 'refuses a full volume with no copy on it',
    freeBytes: 0,
    holdsJournals: false,
    copies: [],
    expected: { kind: 'refused', neededBytes: 210, mostFreeBytes: 0 },
  },
  {
    title: 'counts the journals that share the volume',
    freeBytes: 309,
    holdsJournals: true,
    copies: [],
    expected: { kind: 'refused', neededBytes: 310, mostFreeBytes: 309 },
  },
] as const)('it $title', (row) => {
  expect(
    pickCopyPlan({
      dataBytes: 100,
      freeBytes: row.freeBytes,
      holdsJournals: row.holdsJournals,
      copies: row.copies,
    }),
  ).toStrictEqual(row.expected);
});
