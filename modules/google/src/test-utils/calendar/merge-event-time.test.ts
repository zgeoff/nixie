import { expect, test } from 'bun:test';
import { mergeEventTime } from './merge-event-time.ts';

test.each([
  ['takes a day in place of the moment', { date: '2027-03-04', dateTime: null }, '2027-03-04'],
  ['refuses a day beside the moment that stays', { date: '2027-03-04' }, null],
  ['refuses a time with neither', { dateTime: null }, null],
])('it %s', (_name, given, date) => {
  const merged = mergeEventTime({ dateTime: '2027-03-02T09:00:00+13:00' }, given);
  const expected = date === null ? null : { date };

  expect(merged).toStrictEqual(expected);
});
