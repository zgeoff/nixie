import { expect, test } from 'bun:test';
import { buildMemoryImport } from './build-memory-import.ts';

test('it writes each version with its clear facts and cites, then the pin and the retirement, keeping the short ID and numbers', () => {
  const built = buildMemoryImport({
    itemID: 'item-1',
    shortID: 'i3k9p',
    firstVersion: 2,
    versions: [
      {
        eventID: 'e-2',
        atMs: 2000,
        actorID: 'owner-1',
        subject: 'owner',
        provenance: 'owner',
        untilMs: null,
        sources: [{ type: 'conversation.message', id: 'm-1' }],
        writer: { byOwner: true, threadID: null, model: null },
        content: {
          kind: 'present',
          text: 'Walks the dog at seven',
          gist: 'dog walks',
          topic: 'home/dog',
          triggers: ['dog'],
          quote: 'I am out with the dog at seven',
        },
      },
      {
        eventID: 'e-3',
        atMs: 3000,
        actorID: 'assistant-1',
        subject: 'owner',
        provenance: 'untrusted',
        untilMs: 9000,
        sources: [],
        writer: { byOwner: false, threadID: null, model: null },
        content: { kind: 'erased', erasedAtMs: 4000 },
      },
    ],
    pinned: { eventID: 'e-4', atMs: 5000, actorID: 'owner-1' },
    retired: { eventID: 'e-5', atMs: 6000, actorID: 'owner-1' },
  });

  expect(built).toStrictEqual({
    kind: 'records',
    records: [
      {
        eventID: 'e-2',
        atMs: 2000,
        actorID: 'owner-1',
        kind: 'memory.item-written',
        subject: { type: 'memory.item', id: 'item-1' },
        references: [{ role: 'cites', target: { type: 'conversation.message', id: 'm-1' } }],
        clear: {
          versions: expect.objectContaining({ version: 2 }),
          memory: {
            subject: 'owner',
            provenance: 'owner',
            labelsProvenance: 'owner',
            untilMs: null,
            writer: { byOwner: true, threadID: null, model: null },
            wordsVersion: 2,
          },
        },
        shortID: 'i3k9p',
        content: {
          kind: 'present',
          payload: {
            body: {
              text: 'Walks the dog at seven',
              gist: 'dog walks',
              topic: 'home/dog',
              triggers: ['dog'],
              subject: 'owner',
              untilMs: null,
              sources: [{ type: 'conversation.message', id: 'm-1' }],
              quote: 'I am out with the dog at seven',
            },
          },
        },
      },
      {
        eventID: 'e-3',
        atMs: 3000,
        actorID: 'assistant-1',
        kind: 'memory.item-edited',
        subject: { type: 'memory.item', id: 'item-1' },
        references: [],
        clear: {
          versions: expect.objectContaining({ version: 3 }),
          memory: {
            subject: 'owner',
            provenance: 'untrusted',
            labelsProvenance: 'untrusted',
            untilMs: 9000,
            writer: { byOwner: false, threadID: null, model: null },
            wordsVersion: 3,
          },
        },
        content: { kind: 'erased', erasedAtMs: 4000 },
      },
      {
        eventID: 'e-4',
        atMs: 5000,
        actorID: 'owner-1',
        kind: 'memory.item-flagged',
        subject: { type: 'memory.item', id: 'item-1' },
        references: [],
        clear: { versions: expect.objectContaining({ version: 3 }) },
        content: { kind: 'present', payload: {} },
      },
      {
        eventID: 'e-5',
        atMs: 6000,
        actorID: 'owner-1',
        kind: 'memory.item-retired',
        subject: { type: 'memory.item', id: 'item-1' },
        references: [],
        clear: { versions: expect.objectContaining({ version: 3 }) },
        content: { kind: 'present', payload: {} },
      },
    ],
  });
});

test('it refuses a version whose body memory would not store', () => {
  const built = buildMemoryImport({
    itemID: 'item-1',
    shortID: 'i3k9p',
    firstVersion: 0,
    versions: [
      {
        eventID: 'e-1',
        atMs: 1000,
        actorID: 'owner-1',
        subject: 'self',
        provenance: 'owner',
        untilMs: null,
        sources: [],
        writer: { byOwner: true, threadID: null, model: null },
        content: { kind: 'present', text: 'Prefers tea', gist: '', topic: '', triggers: [] },
      },
    ],
    pinned: null,
    retired: null,
  });

  expect(built).toMatchObject({ kind: 'invalid', eventID: 'e-1' });
});
