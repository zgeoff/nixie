import { expect, test } from 'bun:test';
import { describeMailState } from './describe-mail-state.ts';

test.each([
  [undefined, null],
  ['sent', null],
  ['queued', 'nixie has not heard yet that it went.'],
  ['failed', 'It did not go.'],
  ['unsure', 'Nobody can tell whether it went.'],
] as const)('it says of a mail whose state is %s: %p', (state, words) => {
  expect(describeMailState(state)).toBe(words);
});
