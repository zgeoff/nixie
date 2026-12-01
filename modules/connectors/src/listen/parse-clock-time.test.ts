import { expect, test } from 'bun:test';
import { parseClockTime } from './parse-clock-time';

test.each([
  ['0:00', 0],
  ['01:10', 70],
  ['3:34', 214],
  ['20:00', 1200],
  ['1:02:05', 3725],
  ['0:00:30', 30],
])('#parseClockTime reads %s as %i seconds', (text, seconds) => {
  expect(parseClockTime(text)).toBe(seconds);
});

test.each(['', '90', '1:75', '1:2', '1:02:5', '-1:00', '1:00:00:00', 'ten past one'])(
  '#parseClockTime returns null for "%s"',
  (text) => {
    expect(parseClockTime(text)).toBeNull();
  },
);
