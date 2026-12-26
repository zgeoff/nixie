import { expect, test } from 'bun:test';
import { formatSessionEvent } from './format-session-event.ts';

test.each([
  ['blocked', 'It is blocked'],
  ['answered', 'It answered a message'],
  ['lost', 'nixie never learned whether it started'],
  ['message-waiting', 'You wrote a message, and nixie has not heard yet that it arrived'],
  ['message-sent', 'You wrote a message'],
  ['message-failed', 'You wrote a message, which did not arrive'],
  ['message-unsure', 'You wrote a message, and nixie never learned whether it arrived'],
] as const)('it words the event %s', (what, text) => {
  expect(formatSessionEvent(what)).toBe(text);
});
