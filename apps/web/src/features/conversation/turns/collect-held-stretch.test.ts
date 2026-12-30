import { expect, test } from 'bun:test';
import { collectHeldStretch } from './collect-held-stretch.ts';

test.each([
  {
    title: 'takes the first page',
    held: { starts: [], hasEarlier: true },
    read: { starts: [5000], hasEarlier: true },
    stretch: { starts: [5000], hasEarlier: true },
  },
  {
    title: 'keeps its starts when new messages move the pages on',
    held: { starts: [1000, 5000], hasEarlier: true },
    read: { starts: [2000, 6000], hasEarlier: true },
    stretch: { starts: [1000, 5000], hasEarlier: true },
  },
  {
    title: 'adds the start of an older page',
    held: { starts: [5000], hasEarlier: true },
    read: { starts: [1000, 6000], hasEarlier: true },
    stretch: { starts: [1000, 5000], hasEarlier: true },
  },
  {
    title: 'learns that nothing is left before it',
    held: { starts: [1000, 5000], hasEarlier: true },
    read: { starts: [1000, 5000], hasEarlier: false },
    stretch: { starts: [1000, 5000], hasEarlier: false },
  },
  {
    title: 'still covers everything once a new message fills the only page',
    held: { starts: [1000], hasEarlier: false },
    read: { starts: [2000], hasEarlier: true },
    stretch: { starts: [1000], hasEarlier: false },
  },
])('it $title', (row) => {
  expect(collectHeldStretch(row.held, row.read)).toStrictEqual(row.stretch);
});
