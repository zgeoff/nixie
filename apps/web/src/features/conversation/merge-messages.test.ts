import { expect, test } from 'bun:test';
import { mergeMessages } from './merge-messages.ts';
import { buildMockMessage } from './test-utils/build-mock-message.ts';

test('it lists the pages, then the caught-up messages, oldest first', () => {
  const merged = mergeMessages(
    [
      buildMockMessage({ messageID: 'msg-1', text: 'Water the ferns?' }),
      buildMockMessage({ messageID: 'msg-2', text: 'Done.' }),
    ],
    [buildMockMessage({ messageID: 'msg-3', text: 'Thanks' })],
    [],
  );

  expect(merged.map((message) => message.messageID)).toStrictEqual(['msg-1', 'msg-2', 'msg-3']);
});

test('it keeps one copy of a message that a page and a catch-up both hold, in its first place', () => {
  const merged = mergeMessages(
    [
      buildMockMessage({ messageID: 'msg-1', text: 'Water the ferns?' }),
      buildMockMessage({ messageID: 'msg-2', text: 'Done.' }),
    ],
    [
      {
        messageID: 'msg-1',
        atMs: 1_800_000_000_000,
        author: { kind: 'actor', actorID: 'actor-owner' },
        state: 'forgotten',
      },
      buildMockMessage({ messageID: 'msg-3', text: 'Thanks' }),
    ],
    [],
  );

  expect(merged).toStrictEqual([
    {
      messageID: 'msg-1',
      atMs: 1_800_000_000_000,
      author: { kind: 'actor', actorID: 'actor-owner' },
      state: 'forgotten',
    },
    buildMockMessage({ messageID: 'msg-2', text: 'Done.' }),
    buildMockMessage({ messageID: 'msg-3', text: 'Thanks' }),
  ]);
});

test('it shows a message as forgotten once any copy says so, though a caught-up copy still has its words', () => {
  const forgotten = {
    messageID: 'msg-1',
    atMs: 1_800_000_000_000,
    author: { kind: 'actor', actorID: 'actor-owner' },
    state: 'forgotten',
  } as const;

  const merged = mergeMessages(
    [forgotten],
    [buildMockMessage({ messageID: 'msg-1', text: 'The key is under the pot.' })],
    [],
  );

  expect(merged).toStrictEqual([
    expect.objectContaining({ messageID: 'msg-1', state: 'forgotten' }),
  ]);
});

test('it shows a message nixie reported forgotten with no text, in its place', () => {
  const merged = mergeMessages(
    [
      {
        messageID: 'msg-1',
        atMs: 1_800_000_000_000,
        author: { kind: 'sender', sender: 'garden' },
        state: 'present',
        text: 'Repot the basil',
      },
    ],
    [],
    ['msg-1'],
  );

  expect(merged).toStrictEqual([
    {
      messageID: 'msg-1',
      atMs: 1_800_000_000_000,
      author: { kind: 'sender', sender: 'garden' },
      state: 'forgotten',
    },
  ]);
});

test('it clears a canonical reply as soon as its native source is erased', () => {
  const merged = mergeMessages(
    [
      {
        ...buildMockMessage({ messageID: 'public-reply', text: 'The shed door is open.' }),
        sourceMessageID: 'inbox-reply',
      },
    ],
    [],
    ['inbox-reply'],
  );

  expect(merged).toStrictEqual([
    {
      messageID: 'public-reply',
      sourceMessageID: 'inbox-reply',
      atMs: 1_800_000_000_000,
      author: { kind: 'actor', actorID: 'actor-owner' },
      state: 'forgotten',
    },
  ]);
});
