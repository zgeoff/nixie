import { expect, test } from 'bun:test';
import { formatLateLine } from './format-late-line.ts';

test.each([
  ['on time', '2027-05-08T08:00:00Z', null],
  ['60 s late', '2027-05-08T08:01:00Z', null],
  [
    '61 s late',
    '2027-05-08T08:01:01Z',
    'It was set for Sat 8 May, 18:00, Sydney, and fired 1 min late.',
  ],
  [
    'hours late',
    '2027-05-08T09:39:30Z',
    'It was set for Sat 8 May, 18:00, Sydney, and fired 1 h 39 min late.',
  ],
  [
    'days late',
    '2027-05-10T12:00:00Z',
    'It was set for Sat 8 May, 18:00, Sydney, and fired 2 days 4 h late.',
  ],
])('it words a reminder that arrives %s', (_case, arrivedAt, expected) => {
  const line = formatLateLine({
    dueAtMs: Date.parse('2027-05-08T08:00:00Z'),
    arrivedAtMs: Date.parse(arrivedAt),
    zone: 'Australia/Sydney',
  });

  expect(line).toBe(expected);
});

test('it names the year of a reminder set for another year than the one it arrives in', () => {
  const line = formatLateLine({
    dueAtMs: Date.parse('2026-12-31T22:00:00Z'),
    arrivedAtMs: Date.parse('2027-01-01T01:00:00Z'),
    zone: 'Europe/London',
  });

  expect(line).toBe('It was set for Thu 31 Dec 2026, 22:00, London, and fired 3 h late.');
});
