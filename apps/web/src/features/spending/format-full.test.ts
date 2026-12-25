import { expect, test } from 'bun:test';
import { formatFull } from './format-full.ts';

test.each([
  ['day', '2026-11-05', "It has used today's allowance. It works again on 5 November."],
  ['week', '2026-11-09', "It has used this week's allowance. It works again on 9 November."],
  ['month', '2026-12-01', "It has used this month's allowance. It works again on 1 December."],
] as const)('it says when a tool works again after a full %s', (period, resetsOn, text) => {
  expect(formatFull({ period, resetsOn }, '2026-11-04')).toBe(text);
});
