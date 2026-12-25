import { expect, test } from 'bun:test';
import { formatMemoryMeta } from './format-memory-meta.ts';
import { buildMockMemoryItem } from './test-utils/build-mock-memory-item.ts';

test.each([
  [
    'an item nixie wrote from one record',
    buildMockMemoryItem({
      provenance: 'untrusted',
      writtenBy: 'assistant',
      sources: [
        { source: { type: 'threads.message', id: 'message-1' }, isForgotten: false, words: null },
      ],
    }),
    'm-7 · about you · nixie wrote it · 1 source · never came up · version 2',
  ],
  [
    'an item nixie wrote from your messages alone',
    buildMockMemoryItem({
      writtenBy: 'assistant',
      sources: [
        {
          source: { type: 'threads.message', id: 'message-1' },
          isForgotten: false,
          words: 'I water the ferns.',
        },
      ],
    }),
    'm-7 · about you · from your own words · 1 source · never came up · version 2',
  ],
  [
    'a retired self-note that you wrote, with a forgotten source',
    buildMockMemoryItem({
      state: 'retired',
      subject: 'self',
      isPinned: true,
      sources: [
        { source: { type: 'threads.message', id: 'message-1' }, isForgotten: true, words: null },
        { source: { type: 'threads.message', id: 'message-2' }, isForgotten: false, words: null },
      ],
    }),
    "m-7 · Retired · Pinned · nixie's self-note · you wrote it · 2 sources, 1 forgotten · never came up · version 2",
  ],
])('it describes %s', (_case, item, expected) => {
  expect(formatMemoryMeta(item)).toBe(expected);
});
