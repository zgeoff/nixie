import { expect, test } from 'bun:test';
import type { PageEntry } from '../messages/read-message-page.ts';
import { toThreadMessage } from './to-thread-message.ts';

test("it reads a message the thread's own actor posted as the assistant's, with its short ID", () => {
  const entry: PageEntry = {
    message: {
      messageID: 'm-1',
      atMs: 10,
      author: { kind: 'actor', actorID: 'assistant-1' },
      state: 'present',
      text: 'On it',
    },
    shortID: 'mab12',
  };

  expect(toThreadMessage(entry, 'assistant-1', {})).toStrictEqual({
    messageID: 'm-1',
    atMs: 10,
    from: 'assistant',
    shortID: 'mab12',
    text: 'On it',
    source: { type: 'conversation.message', id: 'm-1' },
  });
});

test("it reads a message another actor posted as the owner's, and leaves out a missing short ID", () => {
  const entry: PageEntry = {
    message: {
      messageID: 'm-2',
      atMs: 11,
      author: { kind: 'actor', actorID: 'owner-1' },
      state: 'present',
      text: 'Book a table',
    },
    shortID: null,
  };

  expect(toThreadMessage(entry, 'assistant-1', {})).toStrictEqual({
    messageID: 'm-2',
    atMs: 11,
    from: 'owner',
    text: 'Book a table',
    source: { type: 'conversation.message', id: 'm-2' },
  });
});

test.each([
  { sender: 'assistant', expected: { from: 'assistant' } },
  { sender: 'bell', expected: { from: 'sender', sender: 'bell', messageType: 'chime' } },
  { sender: 'kettle', expected: { from: 'sender', sender: 'kettle' } },
])('it reads a message delivered by $sender with its sender and mapped type', (testCase) => {
  const entry: PageEntry = {
    message: {
      messageID: 'm-3',
      atMs: 12,
      author: { kind: 'sender', sender: testCase.sender },
      state: 'present',
      text: 'Ding',
    },
    shortID: 'mcd34',
  };

  expect(toThreadMessage(entry, 'assistant-1', { bell: 'chime' })).toStrictEqual({
    messageID: 'm-3',
    atMs: 12,
    ...testCase.expected,
    shortID: 'mcd34',
    text: 'Ding',
    source: { type: 'conversation.message', id: 'm-3' },
  });
});

test.each([
  {
    state: 'forgotten',
    entry: {
      message: {
        messageID: 'm-4',
        atMs: 13,
        author: { kind: 'actor', actorID: 'owner-1' },
        state: 'forgotten',
      },
      shortID: 'mef56',
    },
  },
  {
    state: 'damaged',
    entry: {
      message: {
        messageID: 'm-4',
        atMs: 13,
        author: { kind: 'actor', actorID: 'owner-1' },
        state: 'damaged',
        detail: 'event e-4 has no text',
      },
      shortID: 'mef56',
    },
  },
] satisfies { state: string; entry: PageEntry }[])(
  'it reads a $state message with null text',
  (testCase) => {
    expect(toThreadMessage(testCase.entry, 'assistant-1', {})).toStrictEqual({
      messageID: 'm-4',
      atMs: 13,
      from: 'owner',
      shortID: 'mef56',
      text: null,
      source: { type: 'conversation.message', id: 'm-4' },
    });
  },
);
