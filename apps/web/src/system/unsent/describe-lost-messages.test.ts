import { expect, test } from 'bun:test';
import { describeLostMessages } from './describe-lost-messages.ts';

test.each([
  [1, 'One message might not have reached Nixie. Signing out deletes the copy on this device.'],
  [3, '3 messages might not have reached Nixie. Signing out deletes the copies on this device.'],
])('it says how many messages leave the browser: %p', (count, sentence) => {
  expect(describeLostMessages(count)).toBe(sentence);
});
