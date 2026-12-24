import { expect, test } from 'bun:test';
import { text } from '@heynixie/threads';
import { buildMessage } from '@heynixie/threads/test-utils';
import { toMessageEntry } from './to-message-entry.ts';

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
