import { expect, test } from 'bun:test';
import { mergeMessages } from './merge-messages.ts';

test('it lists the pages, then the live messages, oldest first', () => {
  const merged = mergeMessages(
    [
      { messageID: 'msg-1', atMs: 1, from: 'owner', state: 'present', text: 'Water the ferns?' },
      { messageID: 'msg-2', atMs: 2, from: 'assistant', state: 'present', text: 'Done.' },
    ],
    [{ messageID: 'msg-3', atMs: 3, from: 'owner', state: 'present', text: 'Thanks' }],
    [],
  );

  expect(merged.map((message) => message.messageID)).toStrictEqual(['msg-1', 'msg-2', 'msg-3']);
});

test('it keeps one copy of a message that a page and the stream both hold, in its first place', () => {
  const merged = mergeMessages(
    [
      { messageID: 'msg-1', atMs: 1, from: 'owner', state: 'present', text: 'Water the ferns?' },
      { messageID: 'msg-2', atMs: 2, from: 'assistant', state: 'present', text: 'Done.' },
    ],
    [
      { messageID: 'msg-1', atMs: 1, from: 'owner', state: 'forgotten' },
      { messageID: 'msg-3', atMs: 3, from: 'owner', state: 'present', text: 'Thanks' },
    ],
    [],
  );

  expect(merged).toStrictEqual([
    { messageID: 'msg-1', atMs: 1, from: 'owner', state: 'forgotten' },
    { messageID: 'msg-2', atMs: 2, from: 'assistant', state: 'present', text: 'Done.' },
    { messageID: 'msg-3', atMs: 3, from: 'owner', state: 'present', text: 'Thanks' },
  ]);
});

test('it shows a message the stream reported forgotten with no text, in its place', () => {
  const merged = mergeMessages(
    [
      {
        messageID: 'msg-1',
        atMs: 1,
        from: 'sender',
        sender: 'reminders',
        state: 'present',
        text: 'Repot the basil',
      },
    ],
    [],
    ['msg-1'],
  );

  expect(merged).toStrictEqual([
    { messageID: 'msg-1', atMs: 1, from: 'sender', sender: 'reminders', state: 'forgotten' },
  ]);
});
