import { expect, test } from 'bun:test';
import { findKeyWarning } from './find-key-warning.ts';

test.each([
  { title: '15 days before', now: '2027-02-28T23:59:59Z', warning: null },
  {
    title: '14 days before',
    now: '2027-03-01T00:00:00Z',
    warning: 'The key of The orchard works until 2027-03-15. Connect a new one before then.',
  },
  {
    title: 'on its last day',
    now: '2027-03-15T23:59:59Z',
    warning: 'The key of The orchard works until 2027-03-15. Connect a new one before then.',
  },
  {
    title: 'the day after',
    now: '2027-03-16T00:00:00Z',
    warning: 'The key of The orchard was due to end on 2027-03-15. Connect a new one.',
  },
])('it says of a key $title: $warning', (row) => {
  const warning = findKeyWarning(
    { name: 'The orchard', state: 'connected', lastDay: '2027-03-15', warnDays: 14 },
    Date.parse(row.now),
  );

  expect(warning).toBe(row.warning);
});

test.each([
  { title: 'a deployment that names no expiry', state: 'connected', lastDay: null },
  { title: 'a key that was refused already', state: 'key-refused', lastDay: '2027-03-15' },
] as const)('it reports nothing for $title', (row) => {
  const warning = findKeyWarning(
    { name: 'The orchard', state: row.state, lastDay: row.lastDay, warnDays: 14 },
    Date.parse('2027-03-14T00:00:00Z'),
  );

  expect(warning).toBeNull();
});
