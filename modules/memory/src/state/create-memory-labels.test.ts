import { expect, test } from 'bun:test';
import { createMemoryLabels } from './create-memory-labels.ts';

test('it keeps the topic and leaves a missing gist empty', () => {
  const labels = createMemoryLabels();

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
        text: 'The pond has overflowed.',
        gist: '',
        topic: 'Home',
        triggers: [],
        subject: 'owner',
        untilMs: null,
        sources: [],
      },
    },
  });

  expect(labels.find('item-1')).toStrictEqual({ gist: '', topic: 'Home' });
});
