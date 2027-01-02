import { expect, test } from 'bun:test';
import { describeMailState } from './describe-mail-state.ts';

test.each([
  [undefined, null],
  ['sent', 'Sent'],
  ['queued', 'Queued'],
  ['failed', 'Not sent'],
  ['unsure', 'Delivery unknown'],
] as const)('it says of a mail whose state is %s: %p', (state, words) => {
  expect(describeMailState(state)).toBe(words);
});
