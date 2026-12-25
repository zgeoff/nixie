import { expect, test } from 'bun:test';
import { formatSessionEvent } from './format-session-event.ts';

test.each([
  ['blocked', 'It is blocked'],
  ['answered', 'It answered a message'],
  ['lost', 'nixie never learned whether it started'],
] as const)('it words the event %s', (what, text) => {
  expect(formatSessionEvent(what)).toBe(text);
});
