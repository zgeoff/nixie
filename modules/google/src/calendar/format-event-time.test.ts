import { expect, test } from 'bun:test';
import { formatEventTime } from './format-event-time.ts';

test.each([
  { text: '2027-03-14T09:30:00+13:00', place: 'start', shown: 'Sun 14 Mar 2027, 09:30 Auckland' },
  { text: '2027-03-13T20:30:00.000Z', place: 'end', shown: 'Sun 14 Mar 2027, 09:30 Auckland' },
  { text: '2027-03-14T00:15:00+13:00', place: 'start', shown: 'Sun 14 Mar 2027, 00:15 Auckland' },
  { text: '2027-03-14', place: 'start', shown: 'Sun 14 Mar 2027 (all day)' },
  { text: '2027-03-15', place: 'end', shown: 'Sun 14 Mar 2027 (all day)' },
  { text: '', place: 'start', shown: 'no time' },
] as const)('it shows $text at the $place as $shown', (row) => {
  expect(formatEventTime(row.text, row.place, 'Pacific/Auckland')).toBe(row.shown);
});

test('it writes the name of a city of two words with a space', () => {
  expect(formatEventTime('2027-03-14T09:30:00Z', 'start', 'America/New_York')).toBe(
    'Sun 14 Mar 2027, 05:30 New York',
  );
});
