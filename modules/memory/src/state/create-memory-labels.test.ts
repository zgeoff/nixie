import { expect, test } from 'bun:test';
import { createMemoryLabels } from './create-memory-labels.ts';

test('it goes by the first 80 characters of the text for an item with no gist, and counts an emoji as one', () => {
  const labels = createMemoryLabels((text) => text);

  labels.projection.apply({
    eventID: 'event-1',
    seq: 1,
    atMs: 1,
    actorID: 'owner',
    kind: 'memory.item-written',
    subject: { type: 'memory.item', id: 'item-1' },
    shortID: 'mem_aaaa',
    references: [],
    clear: {},
    origin: 'imported',
    payload: { kind: 'present' },
    attachments: [],
    data: {
      body: {
        text: '🌧'.repeat(81),
        gist: '',
        topic: 'Home',
        triggers: [],
        subject: 'owner',
        untilMs: null,
        sources: [],
      },
    },
  });

  expect(labels.find('item-1')).toMatchObject({ gist: '🌧'.repeat(80), topic: 'Home' });
});
