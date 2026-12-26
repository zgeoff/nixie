import { expect, test } from 'bun:test';
import { formatCame } from './format-came.ts';

test.each([
  [
    'came on time',
    { dueAtMs: '2027-06-01T09:00+02:00', isLate: false, missed: 0 },
    'It is 2027-06-01T09:00+02:00.',
  ],
  [
    'came late',
    { dueAtMs: '2027-06-01T09:00+02:00', isLate: true, missed: 0 },
    'This was due at 2027-06-01T09:00+02:00, and it came late.',
  ],
  [
    'follows a missed one',
    { dueAtMs: '2027-06-01T09:00+02:00', isLate: true, missed: 1 },
    'This was due at 2027-06-01T09:00+02:00, and it came late. 1 earlier time was missed.',
  ],
  [
    'follows several missed ones',
    { dueAtMs: '2027-06-01T09:00+02:00', isLate: false, missed: 3 },
    'It is 2027-06-01T09:00+02:00. 3 earlier times were missed.',
  ],
])('it says that a time %s', (_name, shown, words) => {
  expect(formatCame(shown)).toBe(words);
});
