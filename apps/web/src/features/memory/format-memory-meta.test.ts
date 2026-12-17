import { expect, test } from 'bun:test';
import { formatMemoryMeta } from './format-memory-meta.ts';

test('it describes an active item nixie wrote about the owner from one message', () => {
  const item = {
    itemID: 'item-1',
    shortID: 'm-7',
    version: 2,
    state: 'active' as const,
    subject: 'owner' as const,
    provenance: 'untrusted' as const,
    text: 'Cycles to the allotment on Saturdays',
    gist: 'Saturday cycling',
    topic: 'home/garden',
    triggers: [],
    isPinned: false,
    untilMs: null,
    createdAtMs: 1,
    editedAtMs: 2,
    sources: [{ source: { type: 'conversation.message', id: 'event-1' }, isForgotten: false }],
  };

  expect(formatMemoryMeta(item)).toBe(
    'm-7 · about you · nixie wrote it · cites 1 event · version 2',
  );
});

test('it marks a retired pinned self-note the owner wrote, with its forgotten sources', () => {
  const item = {
    itemID: 'item-2',
    shortID: 'm-8',
    version: 5,
    state: 'retired' as const,
    subject: 'self' as const,
    provenance: 'owner' as const,
    text: 'Answer in short lines',
    gist: 'short lines',
    topic: 'style',
    triggers: [],
    isPinned: true,
    untilMs: null,
    createdAtMs: 1,
    editedAtMs: 2,
    sources: [
      { source: { type: 'conversation.message', id: 'event-1' }, isForgotten: true },
      { source: { type: 'conversation.message', id: 'event-2' }, isForgotten: false },
    ],
  };

  expect(formatMemoryMeta(item)).toBe(
    "m-8 · Retired · Pinned · nixie's self-note · you wrote it · cites 2 events, 1 forgotten · version 5",
  );
});
