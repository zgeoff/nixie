import { expect, test } from 'bun:test';
import { pickMessageAuthor } from './pick-message-author.ts';

test.each([
  [
    'your own message',
    { kind: 'user', actorID: 'owner', actionID: 'action-1' },
    { kind: 'actor', actorID: 'owner' },
  ],
  [
    'a message of another actor',
    { kind: 'actor', actorID: 'helper', actionID: 'action-1' },
    { kind: 'actor', actorID: 'helper' },
  ],
  [
    'what the conversation itself said',
    { kind: 'thread', threadID: 'conversation' },
    { kind: 'sender', sender: 'assistant' },
  ],
  [
    'a message from another thread',
    { kind: 'thread', threadID: 'garden/bed-1' },
    { kind: 'sender', sender: 'garden', threadID: 'garden/bed-1' },
  ],
  [
    "a feature's own message",
    { kind: 'feature', name: 'garden' },
    { kind: 'sender', sender: 'garden' },
  ],
] as const)('it says who wrote %s', (_title, from, author) => {
  expect(pickMessageAuthor({ from, sender: 'garden', threadID: 'conversation' })).toStrictEqual(
    author,
  );
});
