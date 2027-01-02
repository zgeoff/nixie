import { expect, test } from 'bun:test';
import { formatEntrySpeaker } from './format-entry-speaker.ts';
import type { MomentMessage } from './types.ts';

test.each<readonly [string, MomentMessage]>([
  ['You', { messageID: 'message-1', who: 'user', atMs: 1, text: 'Water the beds', isCut: false }],
  ['nixie', { messageID: 'message-1', who: 'assistant', atMs: 1, text: 'Done', isCut: false }],
  [
    'nixie · garden',
    {
      messageID: 'message-1',
      who: 'others',
      sentBy: { feature: 'garden' },
      atMs: 1,
      text: 'The plan is ready',
      isCut: false,
    },
  ],
  [
    'nixie',
    {
      messageID: 'message-1',
      who: 'assistant',
      sentBy: { thread: 'conversation' },
      atMs: 1,
      text: 'Done',
      isCut: false,
    },
  ],
  [
    'nixie · another thread',
    {
      messageID: 'message-1',
      who: 'assistant',
      sentBy: { thread: 'thread-2' },
      atMs: 1,
      text: 'The plan is ready',
      isCut: false,
    },
  ],
])('it names %s', (expected, entry) => {
  expect(formatEntrySpeaker(entry, 'conversation')).toBe(expected);
});
