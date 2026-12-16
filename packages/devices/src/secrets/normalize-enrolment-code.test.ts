import { expect, test } from 'bun:test';
import { normalizeEnrolmentCode } from './normalize-enrolment-code.ts';

test.each([
  ['ABCDE-FGHJK', 'ABCDEFGHJK'],
  ['abcde fghjk', 'ABCDEFGHJK'],
  ['o1234-il567', '0123411567'],
  [' 12-34 ', '1234'],
])('it reads %p as %p', (typed, expected) => {
  expect(normalizeEnrolmentCode(typed)).toBe(expected);
});
