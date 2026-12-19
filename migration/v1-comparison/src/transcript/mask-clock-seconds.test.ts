import { expect, test } from 'bun:test';
import { maskClockSeconds } from './mask-clock-seconds.ts';

test.each([
  ['"createdAtMs":"2027-05-08T17:00:00.424+10:00"', '"createdAtMs":"2027-05-08T17:00:<ss>+10:00"'],
  ['due at 08:00:07Z', 'due at 08:00:<ss>Z'],
  ['sent="Sat 8 May, 17:00, Sydney"', 'sent="Sat 8 May, 17:00, Sydney"'],
  ['a code of 123:45:678', 'a code of 123:45:678'],
])('it masks the seconds in %p', (text, expected) => {
  expect(maskClockSeconds(text)).toStrictEqual(expected);
});
