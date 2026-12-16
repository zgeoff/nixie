import { expect, test } from 'bun:test';
import type { EventEnvelope } from '@heynixie/core';
import { pickChangeRow } from './pick-change-row.ts';

test.each([
  ['native', 'untrusted', true],
  ['native', 'owner', false],
  ['native', undefined, false],
  ['imported', 'untrusted', false],
] as const)(
  'it marks a %s change with %s provenance as a notice: %p',
  (origin, provenance, isNotice) => {
    const event: EventEnvelope = {
      eventID: 'event-a',
      seq: 7,
      atMs: 1000,
      actorID: 'actor-a',
      kind: 'memory.retired',
      subject: { type: 'memory-item', id: 'item-a' },
      references: [],
      open: provenance === undefined ? null : { provenance },
      origin,
      payload: { kind: 'present' },
      attachments: [],
    };

    const row = pickChangeRow(event, { kind: 'memory.retired', payload: { isLapse: false } }, 3);

    expect(row).toStrictEqual({
      eventID: 'event-a',
      itemID: 'item-a',
      seq: 7,
      change: 'retired',
      version: 3,
      atMs: 1000,
      actorID: 'actor-a',
      provenance: provenance ?? null,
      isNotice,
      undoesEventID: null,
    });
  },
);

test('it records the change an undo undoes, and no change for a quote', () => {
  const event: EventEnvelope = {
    eventID: 'event-b',
    seq: 9,
    atMs: 2000,
    actorID: 'owner-a',
    kind: 'memory.pinned',
    subject: { type: 'memory-item', id: 'item-a' },
    references: [],
    open: { provenance: 'owner', undoes: 'event-a' },
    origin: 'native',
    payload: { kind: 'present' },
    attachments: [],
  };

  const unpinned = pickChangeRow(event, { kind: 'memory.pinned', payload: { isPinned: false } }, 2);
  const quoted = pickChangeRow(event, { kind: 'memory.quoted', payload: { quote: 'a quote' } }, 2);

  expect([unpinned, quoted]).toStrictEqual([
    {
      eventID: 'event-b',
      itemID: 'item-a',
      seq: 9,
      change: 'unpinned',
      version: 2,
      atMs: 2000,
      actorID: 'owner-a',
      provenance: 'owner',
      isNotice: false,
      undoesEventID: 'event-a',
    },
    null,
  ]);
});
