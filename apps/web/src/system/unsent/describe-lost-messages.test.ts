import { expect, test } from 'bun:test';
import { describeLostMessages } from './describe-lost-messages.ts';

test.each([
  [1, 'nixie may not have 1 message you wrote. Signing out removes it from this browser.'],
  [3, 'nixie may not have 3 messages you wrote. Signing out removes them from this browser.'],
])('it says how many messages leave the browser: %p', (count, sentence) => {
  expect(describeLostMessages(count)).toBe(sentence);
});
