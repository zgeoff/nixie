import { expect, test } from 'bun:test';
import { formatEventTime } from './format-event-time.ts';

test.each([
  { text: '2027-03-14T09:30:00+13:00', place: 'start', shown: 'Sun 14 Mar 2027, 09:30 (+13:00)' },
  { text: '2027-03-14T09:30:00.000Z', place: 'end', shown: 'Sun 14 Mar 2027, 09:30 (UTC)' },
  { text: '2027-03-14', place: 'start', shown: 'Sun 14 Mar 2027, all day' },
  { text: '2027-03-15', place: 'end', shown: 'Sun 14 Mar 2027, all day' },
  { text: '', place: 'start', shown: 'no time' },
] as const)('it shows $text at the $place as $shown', (row) => {
  expect(formatEventTime(row.text, row.place)).toBe(row.shown);
});
