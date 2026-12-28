import { expect, test } from 'bun:test';
import { getApplied } from './get-applied.ts';
import { stageGarden } from './stage-garden.ts';

test('it rejects invalid history before starting the host', async () => {
  const staging = stageGarden([
    {
      eventID: '',
      atMs: 1,
      actorID: 'actor',
      kind: 'garden.bed-written',
      subject: { type: 'garden.bed', id: 'bed' },
      content: { kind: 'present', payload: {} },
    },
  ]);

  await expect(staging).rejects.toThrow('set eventID');
});

test('it keeps what a first host wrote readable from a second host on the same store', async () => {
  const garden = await stageGarden();

  await garden.start();

  const written = await garden.change({ kind: 'write', body: { name: 'herbs', plants: [] } });

  const applied = getApplied(written);

  await garden.restart();

  const read = await garden.read(applied.item.item.id);

  expect(read.read).toStrictEqual({ kind: 'found', item: applied.item });
});

test('it keeps the source item ID, short ID, version numbers, times and actors of an item whose versions 1 and 2 the source removed', async () => {
  const ctx = await stageGarden([
    {
      eventID: 'event-source-3',
      atMs: 3000,
      actorID: 'actor-gardener',
      kind: 'garden.bed-written',
      subject: { type: 'garden.bed', id: 'bed-from-source' },
      clear: { versions: { change: 'write', version: 3 } },
      shortID: 'b7k2',
      content: { kind: 'present', payload: { body: { name: 'herbs', plants: ['basil'] } } },
    },
    {
      eventID: 'event-source-4',
      atMs: 4000,
      actorID: 'actor-helper',
      kind: 'garden.bed-edited',
      subject: { type: 'garden.bed', id: 'bed-from-source' },
      clear: { versions: { change: 'edit', version: 4 } },
      content: { kind: 'present', payload: { body: { name: 'herbs', plants: ['basil', 'mint'] } } },
    },
    {
      eventID: 'event-source-flag',
      atMs: 4500,
      actorID: 'actor-helper',
      kind: 'garden.bed-flagged',
      subject: { type: 'garden.bed', id: 'bed-from-source' },
      clear: { versions: { change: 'flag', version: 4, flag: 'watered', on: true } },
      content: { kind: 'present', payload: {} },
    },
  ]);

  await ctx.start();

  const read = await ctx.read('bed-from-source');

  expect(read).toStrictEqual({
    read: {
      kind: 'found',
      item: {
        item: { type: 'garden.bed', id: 'bed-from-source' },
        shortID: 'b7k2',
        version: 4,
        firstVersion: 3,
        state: 'active',
        flags: ['watered'],
        atMs: 4000,
        actorID: 'actor-helper',
        eventID: 'event-source-4',
        body: { name: 'herbs', plants: ['basil', 'mint'] },
      },
    },
    history: [
      {
        version: 3,
        eventID: 'event-source-3',
        atMs: 3000,
        actorID: 'actor-gardener',
        isForgotten: false,
      },
      {
        version: 4,
        eventID: 'event-source-4',
        atMs: 4000,
        actorID: 'actor-helper',
        isForgotten: false,
      },
    ],
  });
});

test('it reads a version the source removed before the import as missing', async () => {
  const ctx = await stageGarden([
    {
      eventID: 'event-source-3',
      atMs: 3000,
      actorID: 'actor-gardener',
      kind: 'garden.bed-written',
      subject: { type: 'garden.bed', id: 'bed-from-source' },
      clear: { versions: { change: 'write', version: 3 } },
      shortID: 'b7k2',
      content: { kind: 'present', payload: { body: { name: 'herbs', plants: ['basil'] } } },
    },
  ]);

  await ctx.start();

  const removed = await ctx.read('bed-from-source', 2);

  expect(removed.read).toStrictEqual({ kind: 'missing' });
});

test('it reads a version the source had erased as forgotten, and the item from its later version', async () => {
  const ctx = await stageGarden([
    {
      eventID: 'event-source-2',
      atMs: 2000,
      actorID: 'actor-gardener',
      kind: 'garden.bed-written',
      subject: { type: 'garden.bed', id: 'bed-from-source' },
      clear: { versions: { change: 'write', version: 2 } },
      shortID: 'b7k2',
      content: { kind: 'erased', erasedAtMs: 2500 },
    },
    {
      eventID: 'event-source-3',
      atMs: 3000,
      actorID: 'actor-gardener',
      kind: 'garden.bed-edited',
      subject: { type: 'garden.bed', id: 'bed-from-source' },
      clear: { versions: { change: 'edit', version: 3 } },
      content: { kind: 'present', payload: { body: { name: 'herbs', plants: ['mint'] } } },
    },
  ]);

  await ctx.start();

  const erased = await ctx.read('bed-from-source', 2);
  const current = await ctx.read('bed-from-source');

  expect({ erased: erased.read, current: current.read.kind }).toStrictEqual({
    erased: { kind: 'forgotten' },
    current: 'found',
  });
});

test('it continues an imported item at the version after its last', async () => {
  const ctx = await stageGarden([
    {
      eventID: 'event-source-7',
      atMs: 7000,
      actorID: 'actor-gardener',
      kind: 'garden.bed-written',
      subject: { type: 'garden.bed', id: 'bed-from-source' },
      clear: { versions: { change: 'write', version: 7 } },
      shortID: 'b7k2',
      content: { kind: 'present', payload: { body: { name: 'herbs', plants: ['basil'] } } },
    },
  ]);

  await ctx.start();

  const edited = await ctx.change({
    kind: 'edit',
    id: 'bed-from-source',
    base: 7,
    body: { name: 'herbs', plants: ['mint'] },
  });

  expect(edited).toStrictEqual({
    kind: 'applied',
    changeID: expect.any(String),
    item: {
      item: { type: 'garden.bed', id: 'bed-from-source' },
      shortID: 'b7k2',
      version: 8,
      firstVersion: 7,
      state: 'active',
      flags: [],
      atMs: 0,
      actorID: ctx.ownerID,
      eventID: expect.any(String),
      body: { name: 'herbs', plants: ['mint'] },
    },
  });
});

test('it undoes the first edit after an import back to the imported body', async () => {
  const ctx = await stageGarden([
    {
      eventID: 'event-source-7',
      atMs: 7000,
      actorID: 'actor-gardener',
      kind: 'garden.bed-written',
      subject: { type: 'garden.bed', id: 'bed-from-source' },
      clear: { versions: { change: 'write', version: 7 } },
      shortID: 'b7k2',
      content: { kind: 'present', payload: { body: { name: 'herbs', plants: ['basil'] } } },
    },
  ]);

  await ctx.start();

  const editResult = await ctx.change({
    kind: 'edit',
    id: 'bed-from-source',
    base: 7,
    body: { name: 'herbs', plants: ['mint'] },
  });

  const edited = getApplied(editResult);

  const undone = await ctx.change({ kind: 'undo', changeID: edited.changeID });

  expect(undone).toStrictEqual({
    kind: 'applied',
    changeID: expect.any(String),
    item: {
      ...edited.item,
      version: 9,
      eventID: expect.any(String),
      body: { name: 'herbs', plants: ['basil'] },
    },
  });
});

test('it reads a retired item whose history the feature check would refuse today', async () => {
  const ctx = await stageGarden([
    {
      eventID: 'event-source-2',
      atMs: 2000,
      actorID: 'actor-gardener',
      kind: 'garden.bed-written',
      subject: { type: 'garden.bed', id: 'bed-from-source' },
      clear: { versions: { change: 'write', version: 2 } },
      shortID: 'b7k2',
      content: {
        kind: 'present',
        payload: { body: { name: 'crowded', plants: ['bean', 'pea', 'leek', 'kale'] } },
      },
    },
    {
      eventID: 'event-source-retired',
      atMs: 2600,
      actorID: 'actor-gardener',
      kind: 'garden.bed-retired',
      subject: { type: 'garden.bed', id: 'bed-from-source' },
      clear: { versions: { change: 'retire', version: 2 } },
      content: { kind: 'present', payload: {} },
    },
  ]);

  await ctx.start();

  const read = await ctx.read('bed-from-source');

  expect(read.read).toStrictEqual({
    kind: 'found',
    item: {
      item: { type: 'garden.bed', id: 'bed-from-source' },
      shortID: 'b7k2',
      version: 2,
      firstVersion: 2,
      state: 'retired',
      flags: [],
      atMs: 2000,
      actorID: 'actor-gardener',
      eventID: 'event-source-2',
      body: { name: 'crowded', plants: ['bean', 'pea', 'leek', 'kale'] },
    },
  });
});

test('it rebuilds the same rows for an imported item that starts past version 1 and lost a version', async () => {
  const ctx = await stageGarden([
    {
      eventID: 'event-source-5',
      atMs: 5000,
      actorID: 'actor-gardener',
      kind: 'garden.bed-written',
      subject: { type: 'garden.bed', id: 'bed-from-source' },
      clear: { versions: { change: 'write', version: 5 } },
      shortID: 'b7k2',
      content: { kind: 'present', payload: { body: { name: 'herbs', plants: ['basil'] } } },
    },
    {
      eventID: 'event-source-6',
      atMs: 6000,
      actorID: 'actor-gardener',
      kind: 'garden.bed-edited',
      subject: { type: 'garden.bed', id: 'bed-from-source' },
      clear: { versions: { change: 'edit', version: 6 } },
      content: { kind: 'erased', erasedAtMs: null },
    },
    {
      eventID: 'event-source-7',
      atMs: 7000,
      actorID: 'actor-helper',
      kind: 'garden.bed-edited',
      subject: { type: 'garden.bed', id: 'bed-from-source' },
      clear: { versions: { change: 'edit', version: 7 } },
      content: { kind: 'present', payload: { body: { name: 'herbs', plants: ['thyme'] } } },
    },
    {
      eventID: 'event-source-flag',
      atMs: 7100,
      actorID: 'actor-helper',
      kind: 'garden.bed-flagged',
      subject: { type: 'garden.bed', id: 'bed-from-source' },
      clear: { versions: { change: 'flag', version: 7, flag: 'watered', on: true } },
      content: { kind: 'present', payload: {} },
    },
    {
      eventID: 'event-source-retired',
      atMs: 7200,
      actorID: 'actor-helper',
      kind: 'garden.bed-retired',
      subject: { type: 'garden.bed', id: 'bed-from-source' },
      clear: { versions: { change: 'retire', version: 7 } },
      content: { kind: 'present', payload: {} },
    },
  ]);

  await ctx.start();

  const live = await ctx.readTables();

  await ctx.restart();

  const rebuilt = await ctx.readTables();

  expect(rebuilt).toStrictEqual(live);
});
