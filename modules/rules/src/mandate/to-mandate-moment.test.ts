import { expect, test } from 'bun:test';
import { toMandateMoment } from './to-mandate-moment.ts';

test.each([
  ['started', 'start'],
  ['ended', 'end'],
  ['expired', 'end'],
] as const)('it tells of %s under the moment %s', (event, moment) => {
  expect(toMandateMoment(event)).toBe(moment);
});
