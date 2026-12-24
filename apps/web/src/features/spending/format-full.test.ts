import { expect, test } from 'bun:test';
import { formatFull } from './format-full.ts';

test.each([
  ['day', '2026-11-05', "It has used today's allowance. It works again on November 5."],
  ['week', '2026-11-09', "It has used this week's allowance. It works again on November 9."],
  ['month', '2026-12-01', "It has used this month's allowance. It works again on December 1."],
  ['day', null, 'Its allowance for a day is 0, so it is off. Raise it to start the tool again.'],
] as const)('it says when a tool goes on, for the %s and %s', (period, resetsOn, text) => {
  expect(formatFull({ period, resetsOn })).toBe(text);
});
