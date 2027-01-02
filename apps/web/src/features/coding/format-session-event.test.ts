import { expect, test } from 'bun:test';
import { formatSessionEvent } from './format-session-event.ts';

test.each([
  ['blocked', 'Blocked'],
  ['answered', 'Reply'],
  ['lost', 'Start unconfirmed'],
  ['message-waiting', 'Sending your message'],
  ['message-sent', 'Message sent'],
  ['message-failed', 'Message not delivered'],
  ['message-unsure', 'Delivery unknown'],
] as const)('it words the event %s', (what, text) => {
  expect(formatSessionEvent(what)).toBe(text);
});
