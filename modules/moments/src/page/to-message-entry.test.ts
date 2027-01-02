import { expect, test } from 'bun:test';
import { text } from '@heynixie/threads';
import { buildMessage } from '@heynixie/threads/test-utils';
import { toMessageEntry } from './to-message-entry.ts';

test('it names the message that it stands for', () => {
  const entry = toMessageEntry(
    {
      ...buildMessage({
        declaredBy: text,
        from: { kind: 'heard', feature: 'garden' },
        value: { text: 'Is this blight?' },
      }),
      reference: { type: 'garden.post', id: 'post-1' },
      threadID: 'home',
      sender: 'threads',
      state: 'present',
    },
    { readerID: 'home', words: null },
  );

  expect(entry).toStrictEqual({
    messageID: entry.messageID,
    reference: { type: 'garden.post', id: 'post-1' },
    who: 'user',
    atMs: 0,
    text: 'Is this blight?',
    isCut: false,
  });
});

test('it names the files that came with a message', () => {
  const entry = toMessageEntry(
    {
      ...buildMessage({
        declaredBy: text,
        from: { kind: 'heard', feature: 'garden' },
        value: { text: 'Is this blight?', fileIDs: ['file-1'] },
      }),
      threadID: 'home',
      sender: 'threads',
      state: 'present',
    },
    { readerID: 'home', words: null },
  );

  expect(entry).toStrictEqual({
    messageID: entry.messageID,
    who: 'user',
    atMs: 0,
    text: 'Is this blight?',
    fileIDs: ['file-1'],
    isCut: false,
  });
});
