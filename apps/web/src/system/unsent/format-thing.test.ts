import { expect, test } from 'bun:test';
import { formatThing } from './format-thing.ts';

test('it names the conversation, and each other thing by its type and ID', () => {
  expect([
    formatThing(null),
    formatThing({ type: 'conversation.thread', id: 'bed-plan' }),
  ]).toStrictEqual(['conversation', 'conversation.thread/bed-plan']);
});
