import { expect, test } from 'bun:test';
import { describeGoogleAnswer } from './describe-google-answer.ts';

test.each([
  ['confirmed', 'Google ended its sign-in.'],
  ['waiting', "Google hasn't answered yet. nixie keeps asking it to end the sign-in."],
  [
    'refused',
    "Google refused to end its sign-in. End it on the page for third-party access in that account's Google settings.",
  ],
  [
    'unknown',
    "nixie couldn't tell whether Google ended its sign-in. Check the page for third-party access in that account's Google settings.",
  ],
  ['never-asked', 'nixie never asked Google to end its sign-in.'],
] as const)('it says what Google answered to a forget as %s', (answer, expected) => {
  expect(describeGoogleAnswer(answer)).toBe(expected);
});
