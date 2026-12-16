import { expect, test } from 'bun:test';
import { collectMessages } from './collect-messages.ts';

test('it returns a row with text as a present message from its author', () => {
  expect(
    collectMessages([
      { message_id: 'm-1', at_ms: 5, author_kind: 'actor', author: 'a-1', text: 'Morning' },
    ]),
  ).toStrictEqual([
    {
      messageID: 'm-1',
      atMs: 5,
      author: { kind: 'actor', actorID: 'a-1' },
      state: 'present',
      text: 'Morning',
    },
  ]);
});

test('it returns a row with no text as a forgotten message that keeps its sender', () => {
  expect(
    collectMessages([
      { message_id: 'm-2', at_ms: 6, author_kind: 'sender', author: 'garden-bot', text: null },
    ]),
  ).toStrictEqual([
    {
      messageID: 'm-2',
      atMs: 6,
      author: { kind: 'sender', sender: 'garden-bot' },
      state: 'forgotten',
    },
  ]);
});
