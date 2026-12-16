import { expect, test } from 'bun:test';
import { buildMemoryEvents } from './build-memory-events.ts';
import type { ImportedItem } from './types.ts';

function setupTest() {
  let next = 0;

  const identity = {
    actors: { ownerID: 'owner-1', assistantID: 'assistant-1' },
    eventIDOf: (sequence: number) => `history-${String(sequence)}`,
    citedEventIDOf: (sequence: number) => `message-${String(sequence)}`,
    erasedAtOf: () => 5000,
    newID: () => {
      next += 1;

      return `event-${String(next)}`;
    },
  };

  const item: ImportedItem = {
    itemID: 'item-1',
    shortID: 'kq3v9x0a2b',
    isForgotten: false,
    versions: [
      {
        version: 1,
        sequence: 10,
        atMs: 1000,
        isByOwner: true,
        subject: 'owner',
        untilMs: null,
        citedSequences: [4],
        quotes: [{ sequence: 4, quote: 'I like tea' }],
        content: { text: 'Prefers tea', gist: 'tea', topic: 'food', triggers: [] },
      },
      {
        version: 2,
        sequence: 20,
        atMs: 2000,
        isByOwner: false,
        subject: 'owner',
        untilMs: 9000,
        citedSequences: [],
        quotes: [],
        content: { text: 'Prefers green tea', gist: 'tea', topic: 'food', triggers: [] },
      },
    ],
    changes: [{ kind: 'retired', sequence: 20, atMs: 2000, isByOwner: false, isLapse: false }],
    pins: [{ sequence: 15, atMs: 1500, isPinned: true }],
  };

  return { identity, item };
}

test("it writes each version, quote, pin and retirement in v1 order, citing the message's event and copying the history", () => {
  const ctx = setupTest();
  const records = buildMemoryEvents({ items: [ctx.item], refusals: [] }, ctx.identity);

  expect(
    records.map((record) => [record.kind, record.actorID, record.references ?? []]),
  ).toStrictEqual([
    [
      'memory.remembered',
      'owner-1',
      [{ role: 'cites', target: { type: 'event', id: 'message-4' } }],
    ],
    [
      'memory.quoted',
      'owner-1',
      [{ role: 'copies', target: { type: 'conversation.message', id: 'history-4' } }],
    ],
    ['memory.pinned', 'owner-1', []],
    ['memory.edited', 'assistant-1', []],
    ['memory.retired', 'assistant-1', []],
  ]);

  expect(records.map((record) => record.open)).toStrictEqual([
    { version: 1, shortID: 'kq3v9x0a2b', provenance: 'owner' },
    undefined,
    undefined,
    { version: 2, shortID: 'kq3v9x0a2b', provenance: 'untrusted' },
    undefined,
  ]);

  expect(records[0]?.content).toStrictEqual({
    kind: 'present',
    payload: {
      itemID: 'item-1',
      isPinned: false,
      text: 'Prefers tea',
      subject: 'owner',
      untilMs: null,
      eventIDs: ['message-4'],
      gist: 'tea',
      topic: 'food',
      triggers: [],
    },
  });
});

test("it writes a forgotten item's versions erased, at the time v1 erased them", () => {
  const ctx = setupTest();

  const records = buildMemoryEvents(
    {
      items: [
        {
          ...ctx.item,
          isForgotten: true,
          versions: ctx.item.versions.map((version) => ({ ...version, quotes: [], content: null })),
          changes: [],
          pins: [],
        },
      ],
      refusals: [],
    },
    ctx.identity,
  );

  expect(records.map((record) => [record.kind, record.content])).toStrictEqual([
    ['memory.remembered', { kind: 'erased', erasedAtMs: 5000 }],
    ['memory.edited', { kind: 'erased', erasedAtMs: 5000 }],
  ]);
});

test('it begins an item at its first kept version and folds the pin and retire recorded on the removed versions before it', () => {
  const ctx = setupTest();

  const records = buildMemoryEvents(
    {
      items: [
        {
          ...ctx.item,
          versions: ctx.item.versions.slice(1),
          changes: [{ kind: 'retired', sequence: 18, atMs: 1800, isByOwner: true, isLapse: false }],
          pins: [
            { sequence: 15, atMs: 1500, isPinned: true },
            { sequence: 30, atMs: 3000, isPinned: false },
          ],
        },
      ],
      refusals: [],
    },
    ctx.identity,
  );

  expect(records.map((record) => [record.kind, record.atMs])).toStrictEqual([
    ['memory.remembered', 2000],
    ['memory.retired', 2000],
    ['memory.pinned', 3000],
  ]);

  expect(records[0]?.content).toMatchObject({
    kind: 'present',
    payload: { itemID: 'item-1', isPinned: true, version: 2, text: 'Prefers green tea' },
  });

  expect(records[0]?.open).toStrictEqual({
    version: 2,
    shortID: 'kq3v9x0a2b',
    provenance: 'untrusted',
  });
});
