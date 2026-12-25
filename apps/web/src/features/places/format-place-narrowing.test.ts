import { expect, test } from 'bun:test';
import { formatPlaceNarrowing } from './format-place-narrowing.ts';

test.each([
  {
    title: 'a blocked place',
    narrowing: { place: 'tickets.example.com', isRemoved: false },
    expected: 'Lowered tickets.example.com to blocked',
  },
  {
    title: 'a removed place',
    narrowing: { place: 'tickets.example.com', isRemoved: true },
    expected: 'Removed tickets.example.com',
  },
])('it words $title', (row) => {
  expect(formatPlaceNarrowing(row.narrowing)).toBe(row.expected);
});
